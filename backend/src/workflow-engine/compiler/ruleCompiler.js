const {
  merge, from, of, defer,
  filter, map, tap, mergeMap, concatMap, toArray, catchError, debounceTime, distinctUntilChanged,
} = require("rxjs");
const { NODE_TYPES, BRANCH, CONDITION_OUTCOME } = require("../config/constants");
const { CompilationError } = require("../utils/errors");
const { validateWorkflow, getBranch } = require("./workflowValidator");
const { evaluateCondition, normalizeOperator, getPath } = require("./conditionEvaluator");

/**
 * RULE COMPILER
 *
 *   compile(workflow)             -> PLAN  (plain JSON data, no side effects)
 *   buildStream(plan, source$, d) -> Observable  (the live RxJS pipeline)
 *
 * COMPILING = turn the React Flow graph into an execution plan. Pure and fast.
 * EXECUTING = subscribing to the stream and running actions. That is the engine's job.
 * The compiler never runs an action; it only receives an `executeAction` callback.
 */

// ---------------------------------------------------------------------------
// compile()
// ---------------------------------------------------------------------------
function compile(workflow) {
  const validation = validateWorkflow(workflow);
  if (!validation.valid) throw new CompilationError(validation.errors);

  const nodes = {};
  const next = {};
  for (const node of workflow.nodes) {
    nodes[node.id] = toPlanNode(node);
    next[node.id] = [];
  }
  for (const edge of workflow.edges) {
    next[edge.source].push({
      edgeId: edge.id ?? null,
      target: edge.target,
      branch: getBranch(edge, nodes[edge.source].kind),
    });
  }

  const triggers = Object.values(nodes)
    .filter((n) => n.kind === NODE_TYPES.TRIGGER)
    .map((n) => ({ nodeId: n.id, ...n.config }));

  const kinds = Object.values(nodes).map((n) => n.kind);
  return {
    workflowId: workflow.id ?? null,
    workflowName: workflow.name,
    compiledAt: new Date().toISOString(),
    triggers,
    nodes,
    next,
    executionOrder: topologicalOrder(Object.keys(nodes), next),
    summary: {
      triggers: kinds.filter((k) => k === NODE_TYPES.TRIGGER).length,
      conditions: kinds.filter((k) => k === NODE_TYPES.CONDITION).length,
      actions: kinds.filter((k) => k === NODE_TYPES.ACTION).length,
      edges: workflow.edges.length,
    },
    warnings: validation.warnings,
  };
}

// Normalises a raw React Flow node into the plan's node shape.
// This is the ONE place that knows where node config lives (node.data.*),
// so a different frontend format only needs a change here and in the validator.
function toPlanNode(node) {
  const data = node.data || {};
  switch (node.type) {
    case NODE_TYPES.TRIGGER:
      return {
        id: node.id,
        kind: node.type,
        config: { event: data.event, debounceMs: data.debounceMs ?? 0, distinctField: data.distinctField ?? null },
      };
    case NODE_TYPES.CONDITION:
      return {
        id: node.id,
        kind: node.type,
        config: { field: data.field, operator: normalizeOperator(data.operator), value: data.value },
      };
    default:
      return { id: node.id, kind: node.type, config: { action: data.action, params: data.params || {} } };
  }
}

// Kahn's algorithm: an order where every node appears after all of its predecessors.
function topologicalOrder(ids, next) {
  const indegree = Object.fromEntries(ids.map((id) => [id, 0]));
  for (const id of ids) for (const edge of next[id]) indegree[edge.target] += 1;
  const queue = ids.filter((id) => indegree[id] === 0);
  const order = [];
  while (queue.length) {
    const id = queue.shift();
    order.push(id);
    for (const edge of next[id]) {
      indegree[edge.target] -= 1;
      if (indegree[edge.target] === 0) queue.push(edge.target);
    }
  }
  return order;
}

// ---------------------------------------------------------------------------
// evaluateEvent(): walk the plan for ONE event. Synchronous, pure, no actions run.
//
// Semantics:
//  * conditions chained one after another behave like AND (the 2nd is only reached if the 1st matched)
//  * a node reached by several paths runs at most once per event (OR at a join)
//  * a condition whose data is invalid (field missing / not numeric) follows NEITHER branch
// ---------------------------------------------------------------------------
function evaluateEvent(plan, trigger, data) {
  const active = new Set([trigger.nodeId]);
  const conditions = [];
  const actions = [];

  for (const id of plan.executionOrder) {
    if (!active.has(id)) continue;
    const node = plan.nodes[id];

    if (node.kind === NODE_TYPES.ACTION) {
      actions.push({ nodeId: id, action: node.config.action, params: node.config.params });
      continue;
    }

    let follow = BRANCH.ALWAYS;
    if (node.kind === NODE_TYPES.CONDITION) {
      const result = evaluateCondition(node.config, data);
      conditions.push({ nodeId: id, ...node.config, ...result });
      follow =
        result.outcome === CONDITION_OUTCOME.MATCHED ? BRANCH.TRUE
        : result.outcome === CONDITION_OUTCOME.NOT_MATCHED ? BRANCH.FALSE
        : null;
    }
    if (follow === null) continue;
    for (const edge of plan.next[id]) {
      if (edge.branch === BRANCH.ALWAYS || edge.branch === follow) active.add(edge.target);
    }
  }
  return { conditions, actions };
}

// ---------------------------------------------------------------------------
// buildStream(): the RxJS pipeline.
//
// deps = { executeAction(action, event) -> Promise|value,
//          onEvent(event, trigger), onInvalidEvent(event, reason),
//          onEvaluated(event, trigger, evaluation) }   (all optional hooks)
//
// Emits one "outcome" per processed event:
//   { triggerId, event, conditions: [...], actions: [{..., status: "EXECUTED"|"FAILED"}] }
// ---------------------------------------------------------------------------
function buildStream(plan, source$, deps = {}) {
  const { executeAction, onEvent, onInvalidEvent, onEvaluated } = deps;

  const streams = plan.triggers.map((trigger) => {
    let events$ = source$.pipe(
      // filter: this trigger only cares about its own event type
      filter((event) => event !== null && typeof event === "object" && event.type === trigger.event),
      // tap: side effect only (report malformed payloads) without changing the stream
      tap((event) => {
        if (!isPlainObject(event.data)) onInvalidEvent?.(event, "Event data must be an object");
      }),
      filter((event) => isPlainObject(event.data))
    );

    // debounceTime: wait for a quiet period, then pass only the LAST event (noisy sensors)
    if (trigger.debounceMs > 0) events$ = events$.pipe(debounceTime(trigger.debounceMs));

    // distinctUntilChanged: ignore an event if the watched field has the same value as the previous one
    if (trigger.distinctField) {
      events$ = events$.pipe(
        distinctUntilChanged((prev, curr) =>
          JSON.stringify(getPath(prev.data, trigger.distinctField).value) ===
          JSON.stringify(getPath(curr.data, trigger.distinctField).value)
        )
      );
    }

    return events$.pipe(
      tap((event) => onEvent?.(event, trigger)),
      // map: event -> evaluation (which conditions matched, which actions are due)
      map((event) => ({ event, evaluation: evaluateEvent(plan, trigger, event.data) })),
      tap(({ event, evaluation }) => onEvaluated?.(event, trigger, evaluation)),
      // mergeMap: handle events concurrently, so a slow action never blocks the next event
      mergeMap(({ event, evaluation }) =>
        from(evaluation.actions).pipe(
          // concatMap: actions for ONE event run one after another, in order
          concatMap((action) =>
            defer(() => Promise.resolve(executeAction(action, event))).pipe(
              map((result) => ({ ...action, status: "EXECUTED", result })),
              // catchError INSIDE the inner pipe: a failing action becomes a FAILED
              // record instead of killing the whole workflow stream.
              catchError((error) => of({ ...action, status: "FAILED", error: error?.message ?? String(error) }))
            )
          ),
          toArray(),
          map((actionResults) => ({
            triggerId: trigger.nodeId,
            event,
            conditions: evaluation.conditions,
            actions: actionResults,
          }))
        )
      )
    );
  });

  return merge(...streams);
}

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

module.exports = { compile, buildStream, evaluateEvent };

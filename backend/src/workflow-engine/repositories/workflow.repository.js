const { randomUUID } = require("crypto");

/**
 * In-memory workflow store. This is the "agreed interface" for the database:
 * Rithesh can provide a MongoDB class with the SAME method names and nothing
 * else in the backend has to change.
 *
 *   create(data) / findAll() / findById(id) / update(id, patch) / delete(id)
 */
class InMemoryWorkflowRepository {
  #items = new Map();

  create(data) {
    const workflow = {
      id: randomUUID(),
      name: data.name,
      nodes: data.nodes,
      edges: data.edges,
      createdAt: new Date().toISOString(),
    };
    this.#items.set(workflow.id, workflow);
    return structuredClone(workflow);
  }

  findAll() {
    return [...this.#items.values()].map((w) => structuredClone(w));
  }

  findById(id) {
    const found = this.#items.get(id);
    return found ? structuredClone(found) : undefined;
  }

  update(id, patch) {
    const current = this.#items.get(id);
    if (!current) return undefined;
    const updated = { ...current, ...patch, id: current.id, createdAt: current.createdAt };
    this.#items.set(id, updated);
    return structuredClone(updated);
  }

  delete(id) {
    return this.#items.delete(id);
  }

  clear() {
    this.#items.clear();
  }
}

module.exports = { InMemoryWorkflowRepository, workflowRepository: new InMemoryWorkflowRepository() };

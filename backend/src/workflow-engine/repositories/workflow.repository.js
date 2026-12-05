
const { randomUUID } = require("crypto");
const { getDatabase } = require("../../config/database");

const COLLECTION_NAME = "workflows";

const getCollection = () => {
  return getDatabase().collection(COLLECTION_NAME);
};

class MongoWorkflowRepository {
  async create(data) {
    const workflow = {
      id: randomUUID(),
      name: data.name,
      nodes: data.nodes,
      edges: data.edges,
      createdAt: new Date().toISOString(),
    };

    await getCollection().insertOne(workflow);

    return workflow;
  }

  async findAll() {
    return getCollection()
      .find({})
      .sort({ createdAt: -1 })
      .toArray();
  }

  async findById(id) {
    return getCollection().findOne({ id });
  }

  async update(id, patch) {
    const updateData = {};

    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined && key !== "id" && key !== "createdAt") {
        updateData[key] = value;
      }
    }

    if (Object.keys(updateData).length === 0) {
      return this.findById(id);
    }

    const result = await getCollection().updateOne(
      { id },
      { $set: updateData }
    );

    if (result.matchedCount === 0) {
      return undefined;
    }

    return this.findById(id);
  }

  async delete(id) {
    const result = await getCollection().deleteOne({ id });
    return result.deletedCount > 0;
  }

  async clear() {
    await getCollection().deleteMany({});
  }
}

module.exports = {
  MongoWorkflowRepository,
  workflowRepository: new MongoWorkflowRepository(),
};

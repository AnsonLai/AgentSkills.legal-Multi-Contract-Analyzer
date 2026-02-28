function cloneJsonValue(value) {
  if (typeof globalThis.structuredClone === 'function') {
    return globalThis.structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

export async function createDocumentStore() {
  const blobMap = new Map();
  const jsonMap = new Map();

  return {
    async putBlob(key, blob) {
      blobMap.set(String(key), blob);
    },
    async getBlob(key) {
      return blobMap.get(String(key)) || null;
    },
    async putJson(key, value) {
      jsonMap.set(String(key), cloneJsonValue(value));
    },
    async getJson(key) {
      const value = jsonMap.get(String(key));
      return value == null ? null : cloneJsonValue(value);
    },
    async remove(key) {
      const normalized = String(key);
      blobMap.delete(normalized);
      jsonMap.delete(normalized);
    }
  };
}

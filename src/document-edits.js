// Validate a complete proposal before the controller publishes it or alters history.
export function proposeDocument(document, mutate, validate) {
  if(typeof mutate!=='function') throw Error('缺少文档修改命令');
  const draft=structuredClone(document);
  const value=mutate(draft);
  if(value===false)return null;
  draft.updatedAt=Date.now();
  validate(draft);
  return {document:draft,value};
}

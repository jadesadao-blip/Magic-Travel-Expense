// `babel-preset-expo` is declared explicitly in this package's devDependencies
// even though it arrives transitively with `expo`. Metro's *export* workers
// resolve presets relative to the workspace root, where pnpm's strict layout
// does not expose expo's nested copy — dev bundling happens to find it and
// `expo export` fails with "Cannot find module 'babel-preset-expo'".
module.exports = function (api) {
  api.cache(true);
  return {
    presets: [["babel-preset-expo", { unstable_transformImportMeta: true }]],
  };
};

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "web-no-backend-imports",
      severity: "error",
      comment: "Keep server implementation and credentials out of browser dependencies.",
      from: { path: "^apps/web/src/" },
      to: { path: "^(src|apps/api)/" },
    },
  ],
  options: {
    doNotFollow: {
      path: ["node_modules", "dist", "apps/web/dist", "output", "plugins"],
    },
    tsPreCompilationDeps: true,
    tsConfig: {
      fileName: "tsconfig.json",
    },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      mainFields: ["module", "main", "types", "typings"],
    },
    reporterOptions: {
      text: {
        highlightFocused: true,
      },
    },
  },
};

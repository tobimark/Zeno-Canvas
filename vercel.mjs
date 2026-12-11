export const config = {
  framework: null,
  buildCommand: 'npm run build:web',
  outputDirectory: 'dist',
  redirects: [{source: '/', destination: '/api/open', permanent: false}],
  functions: {
    'api/open.js': {
      includeFiles: '{index.html,package.json,server.mjs,src/**,assets/**,backend/**,deployment/hosted-server.mjs,deployment/hosted-access.mjs}',
      maxDuration: 60,
    },
  },
};

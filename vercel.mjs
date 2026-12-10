const configuredOrigin = process.env.ZENO_API_ORIGIN?.trim() ?? '';
const origin = URL.parse(configuredOrigin);
if (!origin || !/^https:\/\/[^/?#\\]+\/?$/i.test(configuredOrigin) ||
    origin.username || origin.password) {
  throw new Error('Set ZENO_API_ORIGIN to the HTTPS origin of the cloud-ready Zeno gateway, without a path or credentials.');
}

export const config = {
  framework:null,
  buildCommand:'npm run build:web',
  outputDirectory:'dist',
  rewrites:[
    {source:'/docs', destination:'/src/guide.html'},
    {source:'/docs/', destination:'/src/guide.html'},
    {source:'/api/:path*', destination:`${origin.origin}/api/:path*`},
  ],
  headers:[
    {
      source:'/:path*',
      headers:[
        {key:'X-Content-Type-Options', value:'nosniff'},
        {key:'Content-Security-Policy', value:"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"},
      ],
    },
    {
      source:'/api/:path*',
      headers:[
        {key:'Cache-Control', value:'private, no-store'},
        {key:'x-vercel-enable-rewrite-caching', value:'0'},
      ],
    },
  ],
};

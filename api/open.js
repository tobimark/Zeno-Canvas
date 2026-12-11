import {challengeHeaders, hostedAccess, privateHeaders} from '../deployment/hosted-access.mjs';
import {deploymentSettings, openSandbox} from '../deployment/sandbox.mjs';

export function createOpenHandler({env=process.env, open=openSandbox} = {}) {
  let starting;
  return async request => {
    if (request.method !== 'GET') return new Response(null,{status:405,headers:{...privateHeaders,allow:'GET'}});
    if (request.headers.get('sec-fetch-site') === 'cross-site' && request.headers.get('sec-fetch-mode') !== 'navigate') {
      return new Response(null,{status:403,headers:privateHeaders});
    }
    try {
      const authenticate = hostedAccess(env.ZENO_HOSTED_PASSWORD);
      if (!authenticate(request.headers.get('authorization'))) {
        return new Response('Sign in to Zeno Canvas.',{status:401,headers:challengeHeaders});
      }
      const settings = deploymentSettings(env);
      starting ??= open(settings).finally(()=>{starting=undefined;});
      const origin = await starting;
      return new Response(null,{status:302,headers:{...privateHeaders,location:origin+'/'}});
    } catch {
      return new Response('Zeno is unavailable. Check the deployment settings or reopen this link shortly.',
        {status:503,headers:privateHeaders});
    }
  };
}

export default {fetch:createOpenHandler()};

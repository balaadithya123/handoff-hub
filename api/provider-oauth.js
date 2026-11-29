import {providerAction,providerCallback} from '../src/provider-oauth.js';
export default async function handler(req,res){
  try{
    const q=req.query||{};
    if(q.callback==='1'){
      const p=String(q.provider||''),code=String(q.code||''),state=String(q.state||''),error=String(q.error||'');
      if(error)return res.redirect(302,'https://linkaxon.vercel.app/api/connect/'+encodeURIComponent(p)+'?connection_error='+encodeURIComponent(error));
      // GitHub sends users here (code + installation_id, no state) after they install the app from github.com directly.
      // That is not a sign-in we started, so send them back to the portal to click Connect.
      if(code&&!state&&q.installation_id)return res.redirect(302,'https://linkaxon.vercel.app/?installed='+encodeURIComponent(p));
      if(!code||!state)return res.status(400).send('Missing OAuth code or state');
      const r=await providerCallback(p,code,state);
      // Connected, but the GitHub App is not installed on this account yet: send them to the install page.
      if(p==='github'&&r.needsInstall)return res.redirect(302,'https://github.com/apps/linkaxon/installations/new');
      return res.redirect(302,'https://linkaxon.vercel.app/api/connect/'+encodeURIComponent(p)+'?ticket='+encodeURIComponent(r.ticket));
    }
    if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
    const body=typeof req.body==='string'?JSON.parse(req.body||'{}'):(req.body||{});
    return res.status(200).json(await providerAction(body));
  }catch(e){console.error('Provider OAuth failed:',e);return res.status(400).json({error:e?.message||String(e)})}
}

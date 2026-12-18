// Only provision the synthetic local owner used by the isolated acceptance suite.
const db=new URL(process.env.DATABASE_URL)
if(db.host!=='127.0.0.1:55528'||db.pathname!=='/postgres')throw Error('fixture restricted to isolated test DB')
const pool=new (require('pg').Pool)({connectionString:db.toString()})
pool.query(`UPDATE app_user SET plan_exception=jsonb_build_object('dailyReports',60),plan_exception_until=now()+interval '1 day'
 WHERE email='review@siftline.local' AND role='owner' AND (SELECT count(*) FROM app_user)=1 AND EXISTS(SELECT 1 FROM research_artifact)`).then(r=>console.log('Local test fixture',r.rowCount)).finally(()=>pool.end())

const pool=new (require('pg').Pool)({connectionString:process.env.DATABASE_URL})
pool.query(`INSERT INTO collection_source(id,platform_id,primary_provider,delivery_mode,label,target,content_kind,state,tags,created_at,updated_at)
 SELECT $1,id,'external_ingest','push','Reddit · Atlas','{"type":"search","query":"archive"}','post','active',ARRAY['reddit-archive'],now(),now()
 FROM source WHERE code='reddit' ON CONFLICT(id) DO NOTHING`,[process.env.ARCHIVE_ANALYSIS_SOURCE_ID]).then(r=>console.log("Archive source",r.rowCount)).finally(()=>pool.end())

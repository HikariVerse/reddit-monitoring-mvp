"""Local browser smoke test with isolated credentials. No external requests."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json,sys
root=Path(__file__).resolve().parents[1]
out=root/'output'/'atlas'
credentials=json.loads((out/'development.json').read_text('utf-8-sig'))
origin='http://127.0.0.1:15989'
def load(n):return json.loads((out/f'frozen-v1-{n}.json').read_text('utf8'))['result']
with sync_playwright() as p:
 b=p.chromium.launch(channel='chrome',headless=True)
 ctx=b.new_context(viewport={'width':1512,'height':1040})
 r=ctx.request.post(origin+'/api/v1/auth/login',headers={'Origin':origin},data={k:credentials[k] for k in ('email','password')})
 assert r.ok,r.status
 t=ctx.new_page()
 t.set_default_timeout(22000)
 errors=[]
 t.on('pageerror',lambda e:errors.append(str(e)[:225]))
 t.route('**/*',lambda route:route.continue_() if route.request.url.startswith(origin+'/') else route.abort())
 url=origin+'/explore?view=atlas&studyId='
 study=load(2)
 t.goto(url+study['id'])
 try:
  t.locator('.ax-lead').wait_for()
  t.wait_for_timeout(1000)
  t.screenshot(path=out/'workspace.png')
  print(t.locator('.ax').inner_text()[:210])
  t.locator('button').filter(has_text='支持 1').first.click()
  t.locator('dialog[open] mark').first.wait_for()
  t.screenshot(path=out/'evidence.png')
  t.keyboard.press("Escape")
  for button in ['条件对比','属性网络','实际行为']:
   t.get_by_role('button',name=button,exact=True).first.click()
   t.locator('.ax main button.chosen').filter(has_text=button).first.wait_for()
   t.locator('.ax main button.chosen').first.scroll_into_view_if_needed()
   t.wait_for_timeout(800)
   t.screenshot(path=out/(button+'.png'))
  views=[]
  for i in [1,8,9,2]:
   t.goto(url+load(i)['id'])
   t.locator('.ax-lead').wait_for()
   for k in ['条件对比','属性网络','场景需求','验证机会','观点交锋','发言时间']:
    with t.expect_response(lambda res:'/analysis/' in res.url and '/v1/research/studies/' in res.url) as info:
     t.get_by_role('button',name=k,exact=True).first.click()
    assert info.value.ok,(info.value.status,k)
    t.locator('.ax main button.chosen').filter(has_text=k).first.wait_for()
    n=len(info.value.json()['rows'])
    views.append([i,k,n])
    if n:
     panel=t.locator('#ax-panel')
     panel.locator('summary').filter(has_text='逐组核对原声').click()
     target=panel.locator('details[open]').filter(has_text='逐组核对原声').locator('button').first
     target.wait_for()
     target.press('Enter')
     t.locator('dialog[open] mark').first.wait_for()
     t.keyboard.press('Escape')
    t.wait_for_timeout(480)
   if i==2:
    t.get_by_role('button',name='阅读报告 ↗').click()
    link=t.get_by_role('button',name='查看开放知识与引用 ↗')
    link.wait_for()
    t.screenshot(path=out/'native-report.png')
    link.click()
    t.locator('.ax-lead').wait_for()
  t.set_viewport_size({'width':390,'height':850})
  t.wait_for_timeout(500)
  w=t.evaluate('document.documentElement.scrollWidth')
  print('mobile',w)
  t.screenshot(path=out/'mobile.png')
  (out/'browser.json').write_text(json.dumps(dict(views=views,report=True,width=w,errors=errors,study=study['id']),ensure_ascii=False),'utf8')
  assert not errors and w<=390
 except Exception:
  print('errors',errors[:3],t.locator('body').inner_text()[-380:])
  t.screenshot(path=out/'ui-failed.png')
  raise
 finally:b.close()

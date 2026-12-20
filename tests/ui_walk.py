"""瀏覽器走查：四種學生把主要按鈕都按一遍，抓 npm test 看不到的畫面錯誤。
   python3 tests/ui_walk.py        不接 AI
   python3 tests/ui_walk.py ai     用真 AI 走兩種（要有 .env.local，會花費）
需要 Python 的 playwright 與它的 Chromium；自己開 8097 埠、用暫存資料夾，走完就關。
"""
import sys,time,subprocess,os,tempfile,re
from playwright.sync_api import sync_playwright
S=tempfile.mkdtemp()+'/'; R=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); ai=sys.argv[1:2]==['ai']; port='8097'
env={k:v for k,v in os.environ.items() if k!='ANTHROPIC_API_KEY'}; env.update(PORT=port,PLAN_DIR=tempfile.mkdtemp(dir=S))
srv=subprocess.Popen(['node']+(['--env-file=.env.local'] if ai else [])+['server/index.js'],cwd=R,env=env,stdout=open(S+'srv.log','w'),stderr=subprocess.STDOUT); time.sleep(1.5)
def chat(pg): return pg.evaluate('document.getElementById("chat").innerText')
def settle(pg):
    last=None; same=0
    for _ in range(200):
        cur=chat(pg); live=pg.locator('.step.live').count()+pg.locator('.dots').count()+(1 if pg.locator('#send').is_disabled() else 0); same=same+1 if cur==last and not live else 0; last=cur
        if same>=6: return
        time.sleep(.4)
def say(pg,t): pg.fill('#say',t); pg.locator('#send').click(); time.sleep(.6); settle(pg)
def chip(pg,t):
    b=pg.locator('#chips button',has_text=t)
    if not b.count(): return False
    b.first.click(); time.sleep(.6); settle(pg); return True
P=[('一句說完',["政大資管，平均84，想讀資料科學，存款30，家裡150，每個月存五千"],[]),('什麼都沒有',["台大中文，平均82，想讀商業分析，沒有存款也沒有收入，沒有其他支援"],[]),('工作中',["輔大企管，平均86，想讀商業分析","存款 60 萬，每月存 1 萬","沒有，跳過"],["貸款最多 50 萬"]),('支援多',["成大統計，平均80，想讀資料科學","還是學生，存款一兩萬","爸爸出一百，媽媽出八十"],["我不想貸款"])]
if ai: P=[P[0],P[2]]
bad=[]
try:
    with sync_playwright() as p:
        b=p.chromium.launch(args=['--use-angle=swiftshader'])
        for name,says,then in P:
            ctx=b.new_context(viewport={'width':390,'height':844} if name in('一句說完','支援多') else {'width':1280,'height':900},reduced_motion='reduce'); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
            def ck(ok,what):
                print('  ','✓' if ok else '✗',what);
                if not ok: bad.append(name+'：'+what)
            print('\n##',name); pg.goto(f'http://127.0.0.1:{port}/advisor.html'); pg.wait_for_selector('#say'); time.sleep(1.5)
            for t in says: say(pg,t)
            if len(says)==1: ck(pg.locator('#chips button',has_text='對，用這些算').count()==1,'念一次讓他按對：'+(re.findall('你剛剛說.*',chat(pg)) or ['沒有'])[-1]); chip(pg,'對，用這些算')
            t=chat(pg); ck('下一步' in t and pg.locator('.way').count()>0,'有結果、有方案 '+str(pg.locator('.way').count())); print('    ',(re.findall('用你的.*',t) or ['?'])[-1]); print('     發現：',pg.locator('.crew h3').last.inner_text()) if pg.locator('.crew h3').count() else print(t[-400:])
            card=pg.locator('.plan:not(.grants)').last.inner_text(); tot,short=(re.findall(r'一共 ([\d,]+) 萬',card) or ['?'])[0],(re.findall(r'還差 ([\d,]+) 萬',card) or ['0'])[0]
            pg.evaluate("()=>[...document.querySelectorAll('button')].find(b=>/費用明細/.test(b.textContent)).click()"); time.sleep(.7); d=pg.locator('#sheet-body').inner_text(); ds=(re.findall(r'還差\s*([\d,]+) 萬',d) or ['0'])[0]; ck(ds==short,f'費用明細的缺口 {ds} 和卡片 {short} 一樣'); sc=pg.locator('#sheet-body [aria-pressed=true]').first.inner_text() if pg.locator('#sheet-body [aria-pressed=true]').count() else '?'; ck(sc in card,'費用明細先看選定的學校 '+sc); pg.locator('#sheet-x').click(); time.sleep(.4)
            n=len(chat(pg)); ok=chip(pg,'有哪些獎學金可以申請'); g=pg.locator('.grants'); ck(ok and g.count()>0 and '英鎊' in g.last.inner_text(),'獎學金清單：'+(g.last.inner_text().replace('\n',' ')[:150] if g.count() else '沒有'))
            ck(pg.locator('#chips button').count()>0,'按鈕還在')
            ok=chip(pg,'我到底能不能去'); last=pg.locator('.msg.shiba').last.inner_text(); ck(ok and len(last)>40,'能不能去：'+last)
            say(pg,'晚一年先工作存錢會不會比較好'); last=pg.locator('.msg.shiba').last.inner_text(); ck(len(last)>40 and '記下' not in last,'晚一年：'+last)
            say(pg,'你會建議我選哪一條'); last=pg.locator('.msg.shiba').last.inner_text(); ck(len(last)>40,'選哪條：'+last)
            for t in then: say(pg,t) if not chip(pg,t) else None
            if then: ck(pg.locator('.crew:not(.old) .way.on').count()==0,'改條件後沒有自動選取')
            w=pg.locator('.crew:not(.old) .way'); k=min(1,w.count()-1); title=w.nth(k).locator('.way-head').inner_text(); w.nth(k).click(); time.sleep(.6); settle(pg); card=pg.locator('.plan:not(.grants)').last.inner_text(); ck(pg.locator('.crew:not(.old) .way.on').count()==1,'選了「'+title+'」，卡片：'+card.replace('\n',' ')[:330])
            pg.get_by_role('button',name='自己調整').last.click(); time.sleep(1); print('     自己調整：',pg.locator('#sheet-body').inner_text().replace('\n',' ')[:120]); pg.locator('#sheet-x').click(); time.sleep(.4)
            say(pg,'我爸 2027 年底退休'); ck('記' in chat(pg) or ai,'記下退休');
            pg.evaluate("()=>[...document.querySelectorAll('button')].find(b=>/選校清單/.test(b.textContent)).click()"); time.sleep(.7); rows=pg.locator('#sheet-body .row'); rows.nth(0).click(); time.sleep(.7); print('     學校：',pg.locator('#sheet-body').inner_text().replace('\n',' ')[:330]); pg.locator('#sheet-x').click(); time.sleep(.4)
            pg.get_by_role('button',name='整理成一頁').last.click(); time.sleep(1.2); pp=pg.locator('.paper').inner_text(); fx=(re.findall(r'英鎊漲 10% 會多 (\d+) 萬',pp) or ['?'])[0]; ck(fx.isdigit() and 15<=int(fx)<=27,f'一頁計畫：英鎊漲 10% 多 {fx} 萬；'+(re.findall('一年總共.*',pp) or ['?'])[0]); ck(pg.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),'一頁計畫沒有撐寬')
            ck(not errs,'主控台沒有錯誤 '+str(errs[:2])); pg.screenshot(path=f'{S}all-{name}.png'); ctx.close()
        b.close()
finally: srv.terminate()
print('\n不通過：',bad or '無')

sys.exit(1 if bad else 0)

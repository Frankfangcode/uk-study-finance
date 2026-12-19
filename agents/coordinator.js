/**
 * 協調者：依序呼叫 A→B→C→D→E 五個 agent，把結果交給 E 審核，最後組成一份回覆。
 *
 * 流程分兩段：
 *   1. 計算：A→B→C→D→E 依序讓各自的模組算出 data。C 在 E 審查前不輸出確定值。
 *   2. 放行與說明：拿到 E 的審查結論後，請 C 依結論重整一次（PASS 才顯示確定值，否則「尚未確定」），
 *      再依 A→B→C→D→E 的順序產生說明文字；每段說明都過數字檢查，最後由 E agent 再對一次。
 *
 * 協調者自己不算數字，也不寫數字：回覆裡的數字只會出現在各 agent 已檢查過的說明裡。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("./base.js"),
      require("./model.js"),
      require("./profile-agent.js"),
      require("./programme-agent.js"),
      require("./cost-agent.js"),
      require("./finance-agent.js"),
      require("./compliance-agent.js"),
      require("../modules/guided/flow.js"),
      require("../modules/a/profile.js"),
      require("../modules/a/consent.js"),
      require("../modules/a/local.js"),
      require("../modules/a/revision.js")
    );
  } else {
    root.AgentCoordinator = factory(
      root.AgentBase, root.AgentModel, root.ProfileAgent, root.ProgrammeAgent,
      root.CostAgent, root.FinanceAgent, root.ComplianceAgent, root.GuidedFlow, root.AProfile, root.AConsent, root.ALocal, root.ARevision
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Base, Model, Profile, Programme, Cost, Finance, Compliance, G, P, Consent, Local, Revision) {
  "use strict";

  var AGENTS = [Profile, Programme, Cost, Finance, Compliance];
  var ORDER = AGENTS.map(function (agent) { return agent.module; });
  var HEADINGS = ["一", "二", "三", "四", "五"];
  var DISCLAIMER = "僅供比較，不保證錄取、簽證或核貸，也不是金融建議。正式 Demo 尚未放行。";

  /** 示範用虛構個案：沿用引導流程的那一份，不另外編一組數字。 */
  function demoCase() {
    var state=G.demoState();
    state.consent={consent_level:2,consent_expires_at:"2099-01-01T00:00:00Z",marketing_consent:false,special_status_consent:false,uses_offshore_model:false};
    return state;
  }

  function resolveModel(opts) {
    opts = opts || {};
    if (opts.model) return opts.model;
    return Model.createModel(opts.provider || "rule");
  }

  // A provider may automatically retry rejected text inside a single agent call.
  function guardedModel(model,guard,scope) {
    const proxy = {provider:model.provider,label:model.label};
    for (const method of ["generate","generateSync"]) {
      if (typeof model[method] === "function") proxy[method] = request => {
        guard(scope);
        return model[method](request);
      };
    }
    return proxy;
  }

  function blocked(reason){
    return {ok:false,blocked:true,reason:reason,agents:[],trace:[],review:[],audit:{ok:false,checks:[]},summary_rejected:false,model_failed:false,provider:"rule",pending:[{module:"A",id:"consent",label:"授權尚未符合本次使用條件"}],reply:"授權尚未符合本次使用條件，未執行財務試算或模型呼叫。"};
  }
  function deny(opts,reason){
    if(opts && opts.session)Consent.revokeSession(opts.session);
    return blocked(reason);
  }
  function preflight(state,opts){
    if(opts && opts.session && opts.session.revoked)return blocked("consent_revoked");
    const guided=!opts?.profileMode || opts.profileMode==="existing-demo";
    const cap=state?.profile?.budget_cap_twd;
    if(guided && (cap==null || (Number.isFinite(cap) && cap>=0)))return null;
    var checked=guided ? {ok:false,missing:["budget_cap_twd"]} : P.validateProfile(state && state.profile,{mode:opts.profileMode});
    if(checked.ok)return null;
    if (opts.session) {
      opts.session.generation++;
      opts.session.result = opts.session.results = opts.session.preps = null;
      if (opts.session.context) {
        opts.session.context.saved = null;
        opts.session.context.cache = {};
      }
    }
    var result=blocked(guided ? "budget_invalid" : "profile_invalid");result.missing=checked.missing;result.errors=checked.errors;
    result.pending=checked.missing.map(function(path){return {module:"A",id:"profile-"+path,label:"必要欄位缺漏："+path};});
    result.reply=guided ? "請用非負數字填入台幣預算。" : "個人資料還沒填好，未派工；請補齊列出的缺漏欄位或修正格式。";
    return result;
  }
  function canonicalProfile(state,opts){
    return opts && opts.profileMode === "full-profile" ? state && state.profile : P.fromDemoState(state);
  }
  function permitted(state,opts,agent){
    return Consent.canDispatch(canonicalProfile(state,opts),agent || "C",opts && typeof opts.now === "function" ? opts.now() : opts && opts.now !== undefined ? opts.now : Date.now());
  }
  function publicPrep(state,opts){
    if (opts?.session) {
      const session = opts.session;
      Consent.revokeSession({context:session.context,history:session.history});
      session.context = session.history = null;
    }
    return Programme.prepare({state:{selected:(state && state.selected || []).slice(),awards:{}},profile:P.projectProfile(canonicalProfile(state,opts),"B")});
  }
  function publicResult(prep,result,model){
    return {ok:!result.model_error,limited:true,audit:Compliance.auditSummaries([{prep:prep,result:result}]),summary_rejected:!!result.summary_rejected,model_failed:!!result.model_error,agents:[result],trace:[{phase:"計算",module:"B"},{phase:"說明",module:"B"}],review:[],pending:result.pending,order:["B"],provider:model.provider,reply:result.summary+"\n僅提供公開選校資訊；未取得財務授權，沒有執行缺口、貸款或金融工具試算。正式 Demo 尚未放行。"};
  }

  function roleContext(agent,state,ctx,opts){
    var profile=P.projectProfile(canonicalProfile(state,opts),agent);
    var selected=(state && state.selected || []).slice();
    if(agent === "A")return {state:state,profileMode:opts && opts.profileMode,programmes:ctx.b?.programmes};
    if(agent === "B"){
      var awards={};
      selected.forEach(function(key){
        awards[key]=Local.awardFlags(state,key);
      });
      return {profile:profile,state:{selected:selected,awards:awards}};
    }
    if(agent === "C")return {
      profile:profile,
      state:{profile:{fxShockPct:opts?.profileMode === "full-profile" ? state.assumptions?.fxShockPct : state.profile?.fxShockPct}},
      a:{selected:(ctx.a.selected || []).slice(),snapshots:Base.clone(ctx.a.snapshots || {}),profile:{monthlyCap:ctx.a.profile && ctx.a.profile.monthlyCap,awardedTwd:ctx.a.profile && ctx.a.profile.awardedTwd}},
      review:Base.clone(ctx.review)
    };
    if(agent === "D"){
      var plans={};
      Object.keys(ctx.c.plans || {}).forEach(function(key){
        var entry=ctx.c.plans[key],scenario=entry.scenario || {};
        plans[key]={school:entry.school,ok:entry.ok,scenario:{plan_id:scenario.plan_id,revision:scenario.revision,snapshot_id:scenario.snapshot_id,fx_rate:scenario.fx_rate,confirmed_gap_twd:scenario.confirmed_gap_twd,deposit:Base.clone(scenario.deposit)}};
      });
      return {profile:profile,b:Base.clone(ctx.b),c:{plans:plans}};
    }
    return {profile:profile,a:{snapshots:Base.clone(ctx.a.snapshots || {})},c:Base.clone(ctx.c)};
  }

  /** 第一段：依序計算。trace 記下實際的呼叫順序。 */
  function prepareAll(state, trace, opts, guard) {
    var ctx = { state: state, profileMode:opts && opts.profileMode };
    var preps = [];
    function step(index, slot, phase) {
      var agent = AGENTS[index];
      if(guard)guard(agent.module === "A" ? "C" : agent.module);
      var prep = agent.prepare(roleContext(agent.module,state,ctx,opts));
      if(guard)guard(agent.module === "A" ? "C" : agent.module);
      preps[index] = prep;
      ctx[slot] = prep.data;
      if (phase) trace.push({ phase: phase, agent: agent.id, module: agent.module });
      return prep;
    }
    // A validates first. Only publish after B returns its programme records.
    guard("C");
    P.validateProfile(state.profile || {}, {mode:ctx.profileMode});
    trace.push({phase:"計算",agent:Profile.id,module:"A"});
    step(1, "b", "計算");
    step(0, "a", null);
    step(2, "c", "計算");
    step(3, "d", "計算");
    var review = step(4, "e", "計算");
    // 把結果交給 E 審核：C 依 E 的結論決定確定值能不能顯示。
    ctx.review = review.data.reviews;
    step(2, "c", "E 審核後放行");
    return preps;
  }

  function verdicts(preps) {
    var cost = preps[2].data.plans || {};
    var reviews = preps[4].data.reviews || {};
    return Object.keys(reviews).map(function (key) {
      return {
        key: key,
        school: (cost[key] && cost[key].school) || key,
        verdict: reviews[key].verdict,
        released: !!(cost[key] && cost[key].released),
      };
    });
  }

  function mergePending(results) {
    var seen = {};
    var out = [];
    results.forEach(function (result) {
      result.pending.forEach(function (item) {
        var id = result.module + "|" + item.label;
        if (seen[id]) return;
        seen[id] = true;
        out.push({ module: result.module, agent: result.agent, id: item.id, label: item.label });
      });
    });
    return out;
  }

  // A bag of correct numbers is insufficient: the same amount can be attached
  // to another school or fee. Keep factual lines intact, allowing reordering.
  function grounded(prep,result) {
    const protectedLines = text => text.trim().split(/\r?\n/).map(s=>s.trim())
      .filter(line=>/[0-9０-９£$%]|核貸|核准|放行|保證|免費|確定|待確認|已核|自報|假設|錄取|免繳|通過|PASS/i.test(line)).sort();
    if (!result.model_error && !result.summary_rejected && result.summary !== prep.template &&
        JSON.stringify(protectedLines(result.summary)) !== JSON.stringify(protectedLines(prep.template))) {
      result.summary = prep.template;
      result.summary_rejected = true;
      result.summary_source = "rule（項目或審查狀態改變，退回模板）";
      result.rejected_reasons = ["金額、所屬項目或審查狀態未保留原句。"];
    }
    const payload = result.data?.envelope?.payload;
    if (payload) {
      payload.explanation = result.summary;
      payload.explanation_by = result.summary_source;
    }
    return result;
  }

  function compose(state, model, preps, results, trace) {
    var audit = Compliance.auditSummaries(results.map(function (result, i) { return { prep: preps[i], result: result }; }));
    var review = verdicts(preps);
    var pending = mergePending(results);
    var rejected = results.filter(function (r) { return r.summary_rejected; });
    var failed = results.filter(function (r) { return r.model_error; });
    var provider = (model && model.provider) || "rule";
    var label = (model && model.label) || provider;

    var lines = ["留學柴務長｜AI 助理（試作）回覆"];
    if (state && state.demo) lines.push("【示範用虛構個案】個人資料、資金與校方強制保險的來源都是虛構的，不是真實個案。");
    lines.push("說明文字來源：" + label + "。數字全部來自模組計算，模型只整理文字。");
    if (failed.length) {
      lines.push("注意：模型呼叫失敗（" + failed[0].model_error + "）以下 " + failed.map(function (r) { return r.module; }).join("、") + " 的說明改用規則模板。");
    }
    if (rejected.length) {
      lines.push("注意：" + rejected.map(function (r) { return r.module; }).join("、") + " 的模型說明沒有通過數字檢查，已丟棄並改用規則模板。");
    }
    results.forEach(function (result, i) {
      lines.push("");
      lines.push(HEADINGS[i] + "、" + result.title);
      lines.push(result.summary);
    });
    lines.push("");
    lines.push("E 審核結論");
    if (!review.length) lines.push("沒有可以審查的方案，總成本、缺口、貸款額與月付都" + Base.NOT_FINAL + "。");
    review.forEach(function (item) {
      lines.push(
        "- " + item.school + "：" + item.verdict + "。" +
        (item.released ? "確定值見上面的成本說明。" : "總成本、缺口、貸款額與月付" + Base.NOT_FINAL + "。")
      );
    });
    lines.push("");
    lines.push("待確認清單");
    if (!pending.length) lines.push("（無）");
    pending.forEach(function (item) { lines.push("- " + item.module + "｜" + item.label + "：" + Base.PENDING); });
    lines.push("");
    lines.push(audit.ok ? "說明文字檢查：每段說明裡的數字都能在對應模組的輸出找到。" : "說明文字檢查：有說明沒通過最後檢查，請不要引用。");
    lines.push(DISCLAIMER);

    return {
      ok: audit.ok && !failed.length,
      provider: provider,
      provider_label: label,
      demo: !!(state && state.demo),
      order: ORDER.slice(),
      trace: trace,
      agents: results,
      review: review,
      pending: pending,
      audit: audit,
      summary_rejected: rejected.length > 0,
      model_failed: failed.length > 0,
      model_errors: failed.map(function (r) { return { agent: r.agent, error: r.model_error }; }),
      reply: lines.join("\n"),
    };
  }

  function begin(state,opts){
    var session=opts && opts.session || Consent.createSession(state);
    session.generation=(session.generation || 0)+1;
    if(opts && opts.session && state !== session.state)session.state=Base.clone(state || {});
    session.result=null;session.results=[];session.preps=[];
    if (session.context) session.context.saved=null;
    var token=session.generation;
    function guard(agent){
      if(session.revoked || session.generation !== token)throw {runStopped:true,reason:session.revoked ? "consent_revoked" : "run_superseded"};
      var permission=permitted(session.state,opts,agent);
      if(!permission.ok){Consent.revokeSession(session);throw {runStopped:true,reason:permission.reason};}
    }
    return {session:session,state:session.state,guard:guard};
  }

  /** Async permission is checked before every model call and after every completion. */
  const running = new WeakMap();
  const explanationModel = new WeakMap();
  function run(state,opts = {}) {
    const session = opts.session;
    if (!session) return execute(state,opts);
    const active = running.get(session);
    const model = opts.model || opts.provider || "rule";
    const fingerprint = Revision.fingerprint(state || {},opts);
    const requested = opts.profileMode === "full-profile" ? state?.profile?.revision : state?.revision;
    const valid = !session.revoked && !preflight(state,{...opts,session:null}) && permitted(state,opts,"C").ok && !opts.signal?.aborted;
    if (valid && session.context && !(requested > session.context.revision)) {
      if (active && active.token === session.generation && active.fingerprint === fingerprint &&
          active.model === model && active.signal === opts.signal) return active.promise;
      if (model === "rule" && session.context.fingerprint === fingerprint && session.context.saved) {
        const saved = Base.clone(session.context.saved);
        saved.change = {changedFields:[],rerunAgents:[],reason:"unchanged"};
        saved.trace = [];
        return Promise.resolve(saved);
      }
    }
    const promise = execute(state,opts);
    const entry = {token:session.generation,fingerprint,model,signal:opts.signal,promise};
    running.set(session,entry);
    const clear = () => {if (running.get(session) === entry) running.delete(session);};
    promise.then(clear,clear);
    return promise;
  }

  async function execute(state,opts){
    try {
      var invalid=preflight(state,opts);if(invalid)return invalid;
      var basic=permitted(state,opts,"B");if(!basic.ok)return deny(opts,basic.reason);
      var work=begin(state,opts),session=work.session;
      state=work.state;
      var financial=permitted(state,opts,"C").ok;
      var model=guardedModel(resolveModel(opts),work.guard,financial ? "C" : "B");
      if(!financial){
        work.guard("B");var prep=publicPrep(state,opts);session.preps=[prep];
        return await Programme.complete(prep,{model:model}).then(function(result){
          work.guard("B");session.result=publicResult(prep,grounded(prep,result),model);return session.result;
        });
      }
      var trace=[],results=session.results;
      var version = Revision.next(session,state,opts.profileMode,canonicalProfile(state,opts));
      version.job.fingerprint = Revision.fingerprint(state,opts);
      var batch = await Local.prepare(state, opts, {
        version:version,
        agents:AGENTS, roleContext, guard:work.guard, profile:canonicalProfile(state,opts)
      });
      work.guard("C");
      if (!batch.preps) return batch.failure;
      var preps = batch.preps;
      trace = batch.trace;
      session.preps=preps;
      var chain=Promise.resolve();
      const sameModel = opts.model || opts.provider || "rule";
      const cachedB = version.previous?.programmeExplanation;
      const reuseB = cachedB && explanationModel.get(version.previous) === sameModel &&
        batch.schools.every(s=>s.ok && s.reused?.B) && cachedB.template === preps[1].template &&
        Base.verifyFor(preps[1],cachedB.result.summary).ok;
      AGENTS.forEach(function(agent,i){
        chain=chain.then(function(){
          work.guard("C");
          if (i === 1 && reuseB) return Base.clone(cachedB.result);
          return agent.complete(preps[i],{model:model});
        }).then(function(result){
          work.guard("C");results[i]=grounded(preps[i],result);
          trace.push({phase:i===1 && reuseB ? "沿用說明" : "說明",agent:agent.id,module:agent.module});
        });
      });
      return await chain.then(function(){
        work.guard("C");
        session.result=Local.finish(compose(state,model,preps,results,trace),batch);
        session.result.revision = version.job.revision;
        session.result.change = version.job.change;
        if (session.result.ok && !results[1].summary_rejected) {
          version.job.programmeExplanation = {template:preps[1].template,result:Base.clone(results[1])};
          explanationModel.set(version.job,sameModel);
        }
        if (!session.history) session.history=[];
        session.history.push({plan_id:version.job.plan_id,revision:version.job.revision,
          schools:Base.clone(batch.schools),review:Base.clone(session.result.review)});
        if (session.result.ok && !opts.model && (!opts.provider || opts.provider === "rule")) {
          version.job.saved = Base.clone(session.result);
        }
        return session.result;
      });
    } catch(error){if(error && error.runStopped)return blocked(error.reason);throw error;}
  }

  // The guided form supplies its actual consent and typed inputs. Never infer
  // consent, budget or private academic details from a demo or another school.
  async function runStudent(state,{session,now,signal,timeoutMs}={}) {
    const out = await run(state,{session,now,signal,timeoutMs,provider:"rule"});
    const {ok,blocked,limited,reason,missing,revision,schools,reports,priorities,reply} = out;
    return {ok,blocked,limited,reason,missing,revision,schools,reports,priorities,reply};
  }

  function runSync(state,opts){
    try{
      var invalid=preflight(state,opts);if(invalid)return invalid;
      var basic=permitted(state,opts,"B");if(!basic.ok)return deny(opts,basic.reason);
      var work=begin(state,opts),session=work.session;
      state=work.state;
      var financial=permitted(state,opts,"C").ok;
      var model=guardedModel(resolveModel(opts),work.guard,financial ? "C" : "B");
      if(!financial){
        work.guard("B");var prep=publicPrep(state,opts);session.preps=[prep];
        var publicOutput=grounded(prep,Programme.completeSync(prep,{model:model}));work.guard("B");
        session.result=publicResult(prep,publicOutput,model);return session.result;
      }
      var trace=[],preps=prepareAll(state,trace,opts,work.guard),results=session.results;
      session.preps=preps;
      AGENTS.forEach(function(agent,i){
        work.guard("C");var result=agent.completeSync(preps[i],{model:model});work.guard("C");
        results[i]=grounded(preps[i],result);trace.push({phase:"說明",agent:agent.id,module:agent.module});
      });
      work.guard("C");session.result=compose(state,model,preps,results,trace);return session.result;
    }catch(error){if(error && error.runStopped)return blocked(error.reason);throw error;}
  }

  return {
    AGENTS: AGENTS,
    ORDER: ORDER,
    DISCLAIMER: DISCLAIMER,
    demoCase: demoCase,
    createSession: Consent.createSession,
    revokeSession: Consent.revokeSession,
    run: run,
    runStudent: runStudent,
    previewStudent: state => Local.studentPreview(runSync(state,{provider:"rule"})),
    runSync: runSync,
  };
});

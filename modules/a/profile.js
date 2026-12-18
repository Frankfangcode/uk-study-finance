/** A student-profile validation and role projections. No calculations or external calls. */
(function(root,factory){
  if(typeof module === "object" && module.exports) module.exports=factory(require("../guided/flow.js"));
  else root.AProfile=factory(root.GuidedFlow);
})(typeof globalThis !== "undefined" ? globalThis : this,function(G){
  "use strict";
  function record(value){return !!value && typeof value === "object" && !Array.isArray(value);}
  function absent(value){return value === null || value === undefined || typeof value === "string" && !value.trim();}
  function at(obj,path){return path.split(".").reduce(function(value,key){return record(value) && Object.prototype.hasOwnProperty.call(value,key) ? value[key] : undefined;},obj);}
  function validateProfile(profile,opts){
    if(opts && opts.mode && ["full-profile","existing-demo"].indexOf(opts.mode) < 0)return {ok:false,missing:[],errors:{mode:"未知畫像模式"},values:null};
    if (opts && opts.mode === "full-profile") {
      var errors={},missing=[];
      var fields=["academic.university","academic.department","academic.grade_scale","goal.countries","goal.field_tags","goal.intake","finance.budget_cap_twd"];
      fields.forEach(function(path){
        var value=at(profile,path);
        if(absent(value) || Array.isArray(value) && !value.length){missing.push(path);errors[path]="請提供必要欄位";}
      });
      if (absent(at(profile,"academic.gpa")) && absent(at(profile,"academic.percentage_avg"))) {
        missing.push("academic.grade");errors["academic.grade"]="請提供GPA或百分制成績，不自行換算";
      }
      function check(path,predicate){var value=at(profile,path);if(!absent(value) && !predicate(value)) errors[path]="欄位格式或範圍不符";}
      function text(value){return typeof value === "string" && !!value.trim();}
      function list(value){return Array.isArray(value) && value.every(text);}
      function number(value){return typeof value === "number" && isFinite(value) && value >= 0;}
      ["academic.university","academic.department","academic.grade_scale","academic.graduation_date","finance.family_income_band","goal.degree"].forEach(function(path){check(path,text);});
      ["goal.countries","goal.field_tags","academic.courses_taken","goal.relax_order","goal.city_preference.exclude","goal.city_preference.include"].forEach(function(path){check(path,list);});
      check("goal.intake",function(value){return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);});
      ["finance.budget_cap_twd","finance.own_funds_twd","finance.family_support_twd","finance.expected_monthly_income_twd","academic.post_grad_work_hours","academic.core_course_avg"].forEach(function(path){check(path,number);});
      check("academic.gpa",function(value){var scale=Number(at(profile,"academic.grade_scale"));return number(value) && isFinite(scale) && scale > 0 && value <= scale;});
      check("academic.percentage_avg",function(value){return number(value) && value <= 100;});
      ["status.full_time_student","finance.other_unsecured_debt","academic.language_test.is_expected","consent.marketing_consent","consent.special_status_consent","consent.uses_offshore_model"].forEach(function(path){check(path,function(value){return typeof value === "boolean";});});
      ["status.age","status.cards_held"].forEach(function(path){check(path,function(value){return number(value) && Number.isSafeInteger(value);});});
      check("plan_id",text);
      check("revision",function(value){return Number.isSafeInteger(value) && value >= 1;});
      check("academic.language_test.type",text);
      check("academic.language_test.score",number);
      ["academic","goal","finance","status","consent","academic.language_test","goal.city_preference"].forEach(function(path){check(path,record);});
      var ok=Object.keys(errors).length === 0;
      return {ok:ok,missing:missing,errors:errors,values:ok ? reportProfile(profile) : null};
    }
    var checked=G.validateProfile(profile || {},{optional:opts && opts.optional});
    return {ok:checked.ok,missing:Object.keys(checked.errors),errors:checked.errors,values:checked.values};
  }
  var ID=["plan_id","revision"];
  var ACADEMIC=["university","department","year","grade_scale","gpa","percentage_avg","core_course_avg","courses_taken","language_test.type","language_test.score","language_test.is_expected","graduation_date","post_grad_work_hours","background_tags"].map(function(key){return "academic."+key;});
  var GOAL=["countries","field_tags","degree","city_preference.exclude","city_preference.include","intake","relax_order"].map(function(key){return "goal."+key;});
  var FINANCE=["own_funds_twd","family_support_twd","family_income_band","expected_monthly_income_twd","other_unsecured_debt"].map(function(key){return "finance."+key;});
  var STATUS=["full_time_student","age","cards_held"].map(function(key){return "status."+key;});
  var CONSENT=["consent_level","consent_expires_at","marketing_consent","special_status_consent","uses_offshore_model"].map(function(key){return "consent."+key;});
  var ROLE_PATHS={B:ID.concat(ACADEMIC,GOAL,["finance.budget_cap_twd"]),C:ID.concat(FINANCE,["goal.degree"]),D:ID.concat(STATUS,["goal.city_preference.exclude","goal.city_preference.include"]),E:ID.concat(STATUS,CONSENT)};
  function pick(profile,paths){
    var out={};
    paths.forEach(function(path){
      var value=at(profile,path);if(value === undefined) return;
      if(value !== null && typeof value === "object" && !Array.isArray(value))return;
      if(Array.isArray(value) && !value.every(function(item){return typeof item === "string";}))return;
      if(["string","number","boolean"].indexOf(typeof value) < 0 && value !== null && !Array.isArray(value))return;
      var parts=path.split("."),target=out;
      parts.slice(0,-1).forEach(function(key){if(!target[key])target[key]={};target=target[key];});
      target[parts[parts.length-1]]=JSON.parse(JSON.stringify(value));
    });
    return out;
  }
  function projectProfile(profile,agent){
    if(!Object.prototype.hasOwnProperty.call(ROLE_PATHS,agent))return {};
    var out=pick(profile,ROLE_PATHS[agent]);
    if(agent === "B" && at(profile,"consent.special_status_consent") === true && typeof profile.special_status === "string")out.special_status=profile.special_status;
    return out;
  }
  function reportProfile(profile){return pick(profile,ID.concat(ACADEMIC,GOAL,FINANCE,STATUS,CONSENT,["finance.budget_cap_twd"]));}
  function fromDemoState(state){
    state=state || {};
    var v=G.validateProfile(state.profile || {}).values;
    var cap=state.profile?.budget_cap_twd;
    var out={
      plan_id:state.plan_id || "demo-plan",revision:state.revision || 1,
      goal:{countries:["UK"],degree:"master",intake:v.intakeYear === null ? null : String(v.intakeYear)+"-09"},
      finance:{budget_cap_twd:Number.isFinite(cap) && cap>=0 ? cap : null,own_funds_twd:v.savings,family_support_twd:v.family,expected_monthly_income_twd:null}
    };
    if(record(state.consent))out.consent=pick({consent:state.consent},CONSENT).consent;
    if(record(state.status))out.status=pick({status:state.status},STATUS).status;
    if(typeof state.special_status === "string")out.special_status=state.special_status;
    return out;
  }
  return {validateProfile:validateProfile,projectProfile:projectProfile,reportProfile:reportProfile,fromDemoState:fromDemoState};
});

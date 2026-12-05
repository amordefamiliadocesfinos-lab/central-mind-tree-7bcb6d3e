/** F24 G2: conservative reference from actual F21/M4 sessions.
 * Same exercise and matching explicitly reported equipment label are required.
 * A label is not proof of physical equipment identity.
 * This is a displayed fact, never an automatic load recommendation.
 */
export type F24HistoryRow = {
  sessionId:string;
  sessionStartedAt:string;
  workoutExerciseId:string;
  exerciseId:string;
  equipmentLabel:string|null;
  loadValue:number|null;
  loadUnit:string|null;
  reps:number|null;
  rir:number|null;
  completedAt:string|null;
};
export type F24HistoryReference = {
  sessionId:string;
  occurredAt:string;
  equipmentLabel:string;
  loadValue:number;
  loadUnit:"kg"|"lb";
  reps:number;
  rir:number|null;
};
const normalized=(value:string|null|undefined)=>(value??"").trim().toLocaleLowerCase("pt-BR");
export function selectF24ComparableHistory(
  exerciseId:string,
  currentConfirmedEquipment:string|null,
  rows:F24HistoryRow[]
):F24HistoryReference|null {
  if(!exerciseId||!normalized(currentConfirmedEquipment))return null;
  const comparable=rows.filter(row=>
    row.exerciseId===exerciseId &&
    normalized(row.equipmentLabel)===normalized(currentConfirmedEquipment) &&
    Number.isFinite(row.loadValue)&&row.loadValue!==null&&row.loadValue>=0 &&
    (row.loadUnit==="kg"||row.loadUnit==="lb") &&
    Number.isInteger(row.reps)&&row.reps!==null&&row.reps>0 &&
    Number.isFinite(Date.parse(row.sessionStartedAt)) &&
    Number.isFinite(Date.parse(row.completedAt??""))
  ).sort((a,b)=>
    Date.parse(b.sessionStartedAt)-Date.parse(a.sessionStartedAt) ||
    Date.parse(b.completedAt!)-Date.parse(a.completedAt!) ||
    a.sessionId.localeCompare(b.sessionId)
  );
  const chosen=comparable[0];
  if(!chosen)return null;
  return {sessionId:chosen.sessionId,occurredAt:chosen.sessionStartedAt,
    equipmentLabel:chosen.equipmentLabel!.trim(),loadValue:chosen.loadValue!,
    loadUnit:chosen.loadUnit as "kg"|"lb",reps:chosen.reps!,
    rir:chosen.rir!==null && Number.isFinite(chosen.rir) && chosen.rir>=0 ? chosen.rir : null};
}

/** Informational history only: exact catalogue identity, most recent completed
 * session with valid factual sets. Never used by the comparable selector. */
export type F24PreparationHistory = {
  occurredAt:string; sessionId:string; equipmentLabel:string|null;
  sets:Array<{loadValue:number;loadUnit:"kg"|"lb";reps:number;rir:number|null}>;
};
export function selectF24PreparationHistory(exerciseId:string, rows:F24HistoryRow[]):F24PreparationHistory|null {
  const valid=rows.filter(row=>row.exerciseId===exerciseId &&
    row.loadValue!==null && Number.isFinite(row.loadValue) && row.loadValue>=0 &&
    (row.loadUnit==="kg"||row.loadUnit==="lb") &&
    row.reps!==null && Number.isInteger(row.reps) && row.reps>0 &&
    Number.isFinite(Date.parse(row.sessionStartedAt)) && Number.isFinite(Date.parse(row.completedAt??"")))
    .sort((a,b)=>Date.parse(b.sessionStartedAt)-Date.parse(a.sessionStartedAt)||
      Date.parse(b.completedAt!)-Date.parse(a.completedAt!)||a.workoutExerciseId.localeCompare(b.workoutExerciseId));
  const first=valid[0];
  if(!first)return null;
  const same=valid.filter(row=>row.sessionId===first.sessionId&&row.workoutExerciseId===first.workoutExerciseId)
    .sort((a,b)=>Date.parse(a.completedAt!)-Date.parse(b.completedAt!));
  return {occurredAt:first.sessionStartedAt,sessionId:first.sessionId,equipmentLabel:first.equipmentLabel,
    sets:same.map(row=>({loadValue:row.loadValue!,loadUnit:row.loadUnit as "kg"|"lb",reps:row.reps!,
      rir:row.rir!==null&&Number.isFinite(row.rir)&&row.rir>=0?row.rir:null}))};
}

/** Latest explicitly identified equipment from a factual prior exercise.
 * A suggestion, never confirmation of the current occurrence. */
export function selectF24PreviousEquipment(exerciseId:string, rows:F24HistoryRow[]):string|null {
 const identified=rows.filter(row=>row.exerciseId===exerciseId && normalized(row.equipmentLabel).length>=2 &&
  Number.isFinite(Date.parse(row.sessionStartedAt)) && Number.isFinite(Date.parse(row.completedAt??"")))
  .sort((a,b)=>Date.parse(b.sessionStartedAt)-Date.parse(a.sessionStartedAt)||
    Date.parse(b.completedAt!)-Date.parse(a.completedAt!)||a.workoutExerciseId.localeCompare(b.workoutExerciseId));
 return identified[0]?.equipmentLabel?.trim()??null;
}
/** Only explicit catalogue evidence can identify a free-load exercise.
 * Missing, mixed or ambiguous equipment remains subject to optional identification. */
export function isF24FreeLoadExercise(equipment:Array<{requirement_type:string;equipmentItem:{equipment_type:string}|null}>|undefined):boolean {
 if(!equipment?.length||equipment.some(e=>!e.equipmentItem))return false;
 const allowed=new Set(["free_weight","bar","bench","bodyweight"]);
 return equipment.every(e=>allowed.has(e.equipmentItem!.equipment_type));
}

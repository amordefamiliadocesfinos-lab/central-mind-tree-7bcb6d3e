import type { DevelopmentStatus, DevelopmentWorkstream } from "./development.types";

type Work = Pick<DevelopmentWorkstream,"id"|"code"|"kind"|"parent_id"|"status">;
export type ManagerColumn = "desenvolvida"|"execucao"|"a_fazer";

// Presentation grouping only. Validation and blockage are never completed.
export function managerColumn(status:DevelopmentStatus):ManagerColumn {
  if(status==="concluido")return "desenvolvida";
  if(status==="planejado")return "a_fazer";
  return "execucao";
}

// The canonical code is the stable number; never renumber from array position.
export function managerFrontCode(item:Pick<Work,"code">):string {return item.code;}

export function managerModuleId(item:Work,byId:ReadonlyMap<string,Work>):string|null {
  const seen=new Set<string>();
  let current:Work|undefined=item;
  while(current){
    if(seen.has(current.id))return null;
    seen.add(current.id);
    if(current.kind==="modulo")return current.id;
    current=current.parent_id?byId.get(current.parent_id):undefined;
  }
  return null;
}

export function managerBoard<T extends Work>(items:readonly T[]){
  const ordered=[...items].sort((a,b)=>a.code.localeCompare(b.code,"pt-BR",{numeric:true})||a.id.localeCompare(b.id));
  const byId=new Map<string,Work>(ordered.map(item=>[item.id,item]));
  const modules=ordered.filter(item=>item.kind==="modulo");
  const fronts=ordered.filter(item=>item.kind!=="modulo");
  const grouped=new Map<string,T[]>(modules.map(item=>[item.id,[]]));
  const unassigned:T[]=[];
  for(const front of fronts){
    const root=managerModuleId(front,byId);
    const group=root?grouped.get(root):undefined;
    if(group)group.push(front);else unassigned.push(front);
  }
  return {modules:modules.map(module=>({module,fronts:grouped.get(module.id)??[]})),unassigned};
}

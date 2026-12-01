import {afterEach,describe,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
import {HydrationView} from "../src/modules/health/components/HealthHydrationD01H";
import {hydrationToday,hydrationTotals,type HydrationEntry,type useHealthHydration} from "../src/modules/health/hooks/useHealthHydration";
type Controller=ReturnType<typeof useHealthHydration>;
const entry=(id:string,beverage:HydrationEntry["beverage"],volume_ml:number,voided_at:string|null=null):HydrationEntry=>({id,athlete_id:"a",log_date:hydrationToday(),beverage,volume_ml,container_label:null,created_at:new Date().toISOString(),voided_at});
const fixture=(overrides:Partial<Controller>={}):Controller=>({entries:[],prefs:null,loading:false,error:"",saving:false,add:vi.fn(async()=>{}),voidEntry:vi.fn(async()=>{}),savePreferences:vi.fn(async()=>{}),reload:vi.fn(async()=>({key:"a:"+hydrationToday(),entries:[],prefs:null})),...overrides});
const show=(h:Controller,date=hydrationToday())=>render(<HydrationView date={date} onDate={vi.fn()} hydration={h}/>);
afterEach(cleanup);
describe("D01-H",()=>{
 it("logs water with one touch and blocks double tap",async()=>{
  let resolve!:()=>void;const h=fixture({add:vi.fn(()=>new Promise<void>(r=>{resolve=r}))});show(h);
  const b=screen.getByRole("button",{name:"Copo 200 ml",exact:true});fireEvent.click(b);fireEvent.click(b);
  expect(h.add).toHaveBeenCalledTimes(1);expect(h.add).toHaveBeenCalledWith("water",200,"Copo",expect.any(String));resolve();
  await waitFor(()=>expect(screen.getByText("Hidratação registrada.")).toBeTruthy());
 });
 it("records custom volume and selected beverage",async()=>{
  const h=fixture();show(h);fireEvent.click(screen.getByRole("button",{name:"Café",exact:true}));
  fireEvent.change(screen.getByLabelText("Outra quantidade (ml)"),{target:{value:"150"}});fireEvent.click(screen.getByRole("button",{name:"Registrar",exact:true}));
  await waitFor(()=>expect(h.add).toHaveBeenCalledWith("coffee",150,null,expect.any(String)));
 });
 it("separates plain water from all drinks and excludes voids",()=>{
  const rows=[entry("1","water",200),entry("2","sparkling_water",300),entry("3","coffee",150),entry("4","water",500,new Date().toISOString())];
  expect(hydrationTotals(rows)).toEqual({water:500,liquids:650});show(fixture({entries:rows}));
  expect(screen.getByTestId("hydration-water").textContent).toBe("500 ml");
  expect(screen.getByTestId("hydration-total").textContent).toBe("650 ml");
 });
 it("allows correction only after confirmation",async()=>{
  const h=fixture({entries:[entry("1","water",200)]});show(h);
  fireEvent.click(screen.getByRole("button",{name:"Anular Água 200 ml"}));expect(h.voidEntry).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Confirmar anulação"}));
  await waitFor(()=>expect(h.voidEntry).toHaveBeenCalledWith("1"));
 });
 it("saves favorite without a required goal",async()=>{
  const h=fixture();show(h);fireEvent.click(screen.getByRole("button",{name:"Preferências"}));
  fireEvent.change(screen.getByLabelText("Nome do recipiente"),{target:{value:"Minha garrafa"}});
  fireEvent.change(screen.getByLabelText("Capacidade (ml)"),{target:{value:"1000"}});
  fireEvent.click(screen.getByRole("button",{name:"Adicionar favorito"}));
  fireEvent.click(screen.getByRole("button",{name:"Salvar preferências"}));
  await waitFor(()=>expect(h.savePreferences).toHaveBeenCalledWith(null,[{label:"Minha garrafa",ml:1000}]));
 });
 it("preserves request on ambiguity and retries only after readback",async()=>{
  const h=fixture({add:vi.fn(async()=>{throw Error("Resposta perdida")})});show(h);
  fireEvent.click(screen.getByRole("button",{name:"Copo 200 ml",exact:true}));
  await waitFor(()=>expect(screen.getByText(/gravação de 200 ml não foi confirmada/)).toBeTruthy());
  expect(screen.queryByRole("button",{name:"Tentar a mesma gravação"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Conferir registros"}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"Tentar a mesma gravação"})).toBeTruthy());
  fireEvent.click(screen.getByRole("button",{name:"Tentar a mesma gravação"}));
  await waitFor(()=>expect(h.add).toHaveBeenCalledTimes(2));
  const calls=vi.mocked(h.add).mock.calls;expect(calls[0]).toEqual(calls[1]);
 });
 it("does not register into a past day",()=>{
  const h=fixture();show(h,"2020-01-01");expect(screen.queryByRole("button",{name:"Copo 200 ml",exact:true})).toBeNull();expect(h.add).not.toHaveBeenCalled();
 });
});

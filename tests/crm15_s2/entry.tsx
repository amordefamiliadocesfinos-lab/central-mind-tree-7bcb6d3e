import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ContactTasksPanel} from '../../src/components/crm/ContactTasksPanel';
import {reset,evidence,writes,tasks,changeFact} from './client';
const existing=new URLSearchParams(location.search).has('existing');reset(existing);
function Fixture(){const [scope,setScope]=useState('A');const [revision,setRevision]=useState(0);const [active,setActive]=useState(false);
 return <><button onClick={()=>setScope(v=>v+'B')}>Alterar contexto</button><button onClick={()=>{changeFact();setRevision(v=>v+1)}}>Alterar fato no servidor</button><pre data-testid="active">{String(active)}</pre><pre data-testid="writes">{JSON.stringify(writes)}</pre><pre data-testid="tasks">{JSON.stringify(tasks)}</pre><ContactTasksPanel contactId="a" currentAction={{contactId:'a',title:'Retomar contato',dueAt:null,source:existing?'official_task':'contact'}} continuityKey={scope} continuityEvidence={evidence} onReviewChange={setActive} onContinuitySaved={()=>setRevision(v=>v+1)}/><span data-testid="rev">{revision}</span></>}
createRoot(document.getElementById('root')!).render(<Fixture/>);

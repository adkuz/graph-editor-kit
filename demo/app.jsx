import React, {useState, useCallback, useEffect, useMemo} from 'react';
import {createRoot} from 'react-dom/client';
import {ReactFlow,ReactFlowProvider,Background,Controls,Handle,Position,BaseEdge,EdgeLabelRenderer,MarkerType,useReactFlow,useNodesState} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './style.css';
import sample from './graph.pg';
import {parseDocument,serializeDocument,readGraph,applyAction} from '../src/index.ts';

function Ports(){return <><Handle type="target" position={Position.Left}/><Handle type="source" position={Position.Right}/></>}
function TaskCard({id,data}){return <div className="card"><Ports/><div className="entity">{data.labels.map(l=>':'+l).join(' ')}</div><strong>{data.name}</strong><small>{id}</small></div>}
function CompactTask({data}){return <div className="compact"><Ports/>{data.name}</div>}
const nodeTypes={card:TaskCard,compact:CompactTask};
function Link({id,sourceX,sourceY,targetX,targetY,markerEnd,data,style}){
 const points=data.via?.length?data.via:[[(sourceX+targetX)/2,(sourceY+targetY)/2+(data.self?-80:data.offset)]];
 const path=`M ${sourceX} ${sourceY} `+points.map(([x,y])=>`L ${x} ${y}`).join(' ')+` L ${targetX} ${targetY}`;
 return <><BaseEdge id={id} path={path} markerEnd={markerEnd} style={style}/><EdgeLabelRenderer>{points.map(([x,y],index)=><div key={index} className="edge-grip nodrag nopan" style={{transform:`translate(-50%,-50%) translate(${x}px,${y}px)`}} onPointerDown={e=>data.start(e,points,index)} title="Перетащить изгиб"><span className="edge-caption">{index===0?data.label:''}</span></div>)}</EdgeLabelRenderer></>
}
const edgeTypes={relation:Link};
const nodeOrigin=[0.5,0.5];
const fitViewOptions={padding:.35,maxZoom:1.65};
function canvasNodes(graph,layout,variant,previous=[]){
 const old=new Map(previous.map(node=>[node.id,node]));
 return Object.values(graph.nodes).map((node,i)=>{const [x,y]=layout.pos[node.id]??[(i%4)*240,Math.floor(i/4)*150];return {...old.get(node.id),id:node.id,type:variant,data:{name:String(node.props.name?.[0]??node.id),labels:node.labels},position:{x,y}}});
}
function Canvas({document,variant,dashed,onAction}){
 const flow=useReactFlow(),[draft,setDraft]=useState(null);
 const {graph,layout}=document;
 const [nodes,setNodes,onNodesChange]=useNodesState(()=>canvasNodes(graph,layout,variant));
 useEffect(()=>{setNodes(previous=>canvasNodes(graph,layout,variant,previous))},[graph,layout,variant,setNodes]);
 const commit=useCallback((part,id,value)=>{setDraft(null);onAction([part==='pos'?{op:'layout.setNodePosition',id,pos:value}:{op:'layout.setEdgePath',id,via:value}]);},[onAction]);
 const startBend=useCallback((e,id,points,index)=>{if(e.button!==0)return;e.stopPropagation();const pointer=e.pointerId;const pointerPos=event=>{const p=flow.screenToFlowPosition({x:event.clientX,y:event.clientY});return [Math.round(p.x),Math.round(p.y)]};const offset=pointerPos(e).map((v,i)=>points[index][i]-v);
  const updated=ev=>{const p=pointerPos(ev).map((v,i)=>v+offset[i]);return points.map((old,i)=>i===index?p:old)};
  const move=ev=>{if(ev.pointerId===pointer)setDraft({part:'path',id,value:updated(ev)})};
  const cleanup=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',end);window.removeEventListener('pointercancel',cancel)};
  const end=ev=>{if(ev.pointerId===pointer){commit('path',id,updated(ev));cleanup()}};
  const cancel=ev=>{if(ev.pointerId===pointer){setDraft(null);cleanup()}};
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',end);window.addEventListener('pointercancel',cancel);
 },[flow,commit]);
 const edges=useMemo(()=>{const edgeList=Object.values(graph.edges);return edgeList.map(edge=>({id:edge.id,source:edge.from,target:edge.to,type:'relation',data:{via:draft?.part==='path'&&draft.id===edge.id?draft.value:layout.path[edge.id],label:edge.labels.join(', '),self:edge.from===edge.to,offset:(edgeList.filter(e=>(e.from===edge.from&&e.to===edge.to)||(e.from===edge.to&&e.to===edge.from)).findIndex(e=>e.id===edge.id))*30,start:(e,points,index)=>startBend(e,edge.id,points,index)},markerEnd:edge.dir==='->'?{type:MarkerType.ArrowClosed,color:'#00796c'}:undefined,style:{stroke:'#00796c',strokeWidth:2,strokeDasharray:dashed?'7 5':undefined}}));},[graph.edges,layout.path,draft,dashed,startBend]);
 const onNodeDragStop=useCallback((_,node,dragged)=>{onAction((dragged?.length?dragged:[node]).map(n=>({op:'layout.setNodePosition',id:n.id,pos:[Math.round(n.position.x),Math.round(n.position.y)]})))},[onAction]);
 return <ReactFlow nodes={nodes} edges={edges} nodeOrigin={nodeOrigin} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={onNodesChange} onNodeDragStop={onNodeDragStop} autoPanOnNodeDrag={false} autoPanOnNodeFocus={false} nodesConnectable={false} deleteKeyCode={null} fitView fitViewOptions={fitViewOptions} minZoom={.35} maxZoom={3}><Background color="#b8c7c0" gap={17}/><Controls showInteractive={false}/></ReactFlow>
}
function App(){
 const [doc,setDoc]=useState(()=>parseDocument(sample)),[filename,setFilename]=useState('graph.pg'),[error,setError]=useState(''),[generation,setGeneration]=useState(0);
 const [variant,setVariant]=useState('card'),[dashed,setDashed]=useState(false),[tab,setTab]=useState('pg');
 const action=useCallback(ops=>{const result=applyAction(doc,{actor:'user',expectedRevision:doc.revision,ops});if(result.ok){setDoc(result.document);setError('')}else setError(result.error)},[doc]);
 async function open(e){const file=e.target.files?.[0];e.target.value='';if(!file)return;try{const next=parseDocument(await file.text());setDoc(next);setFilename(file.name);setGeneration(n=>n+1);setError('')}catch(err){setError('Не удалось открыть '+file.name+': '+err.message)}}
 function download(){const url=URL.createObjectURL(new Blob([serializeDocument(doc)],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}
 return <main><header><div className="app-icon" aria-hidden="true">◇</div><h1>Редактор графа</h1><label className="open">Открыть .pg<input type="file" accept=".pg,text/plain" onChange={open}/></label><button className="save" onClick={download}>Сохранить .pg</button></header>
 {error&&<div role="alert" className="error">{error}</div>}
 <section className="workspace"><div className="toolbar"><strong>{filename}</strong><label>Узлы <select value={variant} onChange={e=>setVariant(e.target.value)}><option value="card">Карточки</option><option value="compact">Компактные</option></select></label><label>Связи <select value={String(dashed)} onChange={e=>setDashed(e.target.value==='true')}><option value="false">Сплошные</option><option value="true">Пунктирные</option></select></label></div>
 <div className="stage"><Canvas key={generation} document={doc} variant={variant} dashed={dashed} onAction={action}/></div><div className="hint">Перетащите карточку или точку изгиба на линии.</div></section>
 <section className="inspector"><nav>{[['pg','Граф для агента'],['layout','Раскладка'],['history','История']].map(([id,name])=><button key={id} aria-pressed={tab===id} onClick={()=>setTab(id)}>{name}</button>)}<span>Ревизия {doc.revision}</span></nav>
 {tab==='pg'?<pre>{readGraph(serializeDocument(doc))}</pre>:tab==='layout'?<pre>{JSON.stringify(doc.layout,null,2)}</pre>:<ol reversed>{[...doc.events].reverse().map(e=><li key={e.rev}><b>#{e.rev}</b> {e.ops.map(o=>o.op+' · '+o.id).join(' / ')}</li>)}</ol>}</section></main>
}
createRoot(document.getElementById('root')).render(<ReactFlowProvider nodeOrigin={nodeOrigin}><App/></ReactFlowProvider>);

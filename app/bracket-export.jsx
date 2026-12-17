'use client';
import {useState} from 'react';
import {exportModel,saveBracketPNG} from '../lib/bracket-export.mjs';
export default function BracketExport(props){const [busy,B]=useState(false),[error,E]=useState('');return <span className="lv-export"><button type="button" className="secondary" disabled={busy} onClick={async()=>{B(true);E('');try{await saveBracketPNG(exportModel(props))}catch(e){E(e.message||String(e))}finally{B(false)}}}>{busy?'匯出中…':'下載籤表 PNG'}</button>{error&&<span role="alert">{error}</span>}</span>}

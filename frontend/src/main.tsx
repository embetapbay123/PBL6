import React from 'react'
import ReactDOM from 'react-dom/client'
import {lazy,Suspense} from 'react'
import './index.css'
import {LiveApp} from './live/LiveApp'
// `?mode=api-tools` keeps the raw API workbench for local development only.
const ApiTools=import.meta.env.DEV?lazy(()=>import('./bootstrap/BootstrapApp').then(module=>({default:module.BootstrapApp}))):null;
const apiTools=import.meta.env.DEV&&ApiTools&&new URLSearchParams(window.location.search).get('mode')==='api-tools';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Suspense fallback={<p role="status">Đang tải…</p>}>{apiTools&&ApiTools?<ApiTools/>:<LiveApp/>}</Suspense>
  </React.StrictMode>,
)

import React from 'react'
import ReactDOM from 'react-dom/client'
// Carbon Charts styles — must be a top-level import in the entry module.
import '@carbon/charts/styles.css'
// Carbon component styles + IBM Plex (compiled from SCSS).
import './index.scss'
import App from './App'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './src/styles/tokens.css'
import './src/styles/components.css'
import './src/styles/effects.css'
import './App.css'
import App from './App.tsx'
import '../landing-liquid.js'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

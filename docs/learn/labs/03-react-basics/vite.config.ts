import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The React plugin turns JSX into JavaScript and enables hot reload.
export default defineConfig({
  plugins: [react()],
})

import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    const env = loadEnv(mode, '.', 'VITE_');
    // Only enforce when at least one VITE_* variable is configured (e.g. local .env),
    // so clean CI checks without .env can still compile.
    if (Object.keys(env).length > 0) {
      const url = env.VITE_SUPABASE_URL?.trim() ?? '';
      const key = env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';
      if (
        !url.startsWith('http') ||
        url.includes('seu-projeto.supabase.co') ||
        !key ||
        key.includes('sua-chave-anon')
      ) {
        throw new Error(
          'Build abortado: variáveis VITE_* encontradas, mas VITE_SUPABASE_URL ou VITE_SUPABASE_ANON_KEY está ausente/inválido. Verifique erros de digitação no arquivo .env.'
        );
      }
    }
  }

  return {
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom'],
            'vendor-supabase': ['@supabase/supabase-js'],
            'vendor-icons': ['lucide-react'],
          },
        },
      },
    },
  };
});

import {defineConfig} from 'vite';
import vue from '@vitejs/plugin-vue';
export default defineConfig({
 plugins:[vue()],
 resolve:{alias:{vue:'vue/dist/vue.esm-bundler.js'}},
 server:{host:'127.0.0.1',port:5174,strictPort:true,proxy:{'/api':'http://127.0.0.1:8787','/trader-api':'http://127.0.0.1:8790'}}
});

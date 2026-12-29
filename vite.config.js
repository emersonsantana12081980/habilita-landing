import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import {servicePages} from './scripts/service-pages.mjs';
export default defineConfig({ plugins: [tailwindcss(),servicePages] });

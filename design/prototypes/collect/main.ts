/// <reference types="vite/client" />
/** 独立设计图稿；不接入业务入口，示例数据仅存在于 design/prototypes。 */
import { createApp } from 'vue';
import '../../../packages/theme/src/styles/tokens.css';
import Exploration from './Exploration.vue';
import './styles.css';

if (!import.meta.env.DEV) throw new Error('采集设计探索仅供开发环境预览');
createApp(Exploration).mount('#collect-design');

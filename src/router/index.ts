import { createRouter, createWebHistory } from 'vue-router'
import type { RouteRecordRaw } from 'vue-router'

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'main',
    component: () => import('../app/views/MainView.vue'),
  },
  {
    path: '/overlay',
    name: 'overlay',
    component: () => import('../overlay/views/OverlayView.vue'),
  },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

export default router


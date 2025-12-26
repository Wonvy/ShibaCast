import { createRouter, createWebHistory } from 'vue-router'
import type { RouteRecordRaw } from 'vue-router'

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'main',
    component: () => import('../app/views/MainView.vue'),
  },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

export default router


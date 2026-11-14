import type { ObjectDirective } from 'vue'

function update(input: HTMLInputElement) {
  const min = Number(input.min || 0), max = Number(input.max || 100)
  const progress = max > min ? (Number(input.value) - min) / (max - min) : 0
  input.style.setProperty('--range-progress', `${Math.min(1, Math.max(0, progress)) * 100}%`)
}

/** Keep the CSS fill in sync for both pointer interaction and v-model changes. */
export const vRangeStyle: ObjectDirective<HTMLInputElement> = {
  mounted(input) { update(input); input.addEventListener('input', onInput) },
  updated(input) { update(input) },
  beforeUnmount(input) { input.removeEventListener('input', onInput) },
}
function onInput(event: Event) { update(event.currentTarget as HTMLInputElement) }

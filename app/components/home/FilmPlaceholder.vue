<script setup lang="ts">
import type { PlaceholderFilm } from '~/utils/exhibition-films'

defineProps<{ film: PlaceholderFilm }>()
</script>

<template>
  <span class="print" :class="film.artwork" aria-hidden="true" />
</template>

<style scoped>
.print {
  position: absolute; inset: 0; overflow: hidden; border-radius: inherit;
  background: var(--composition);
  box-shadow: inset 0 0 0 1px #eeeee514;
}
.print::after {
  content: ''; position: absolute; inset: 0;
  background: repeating-linear-gradient(117deg, transparent 0 2px, #ffffff05 2px 3px),
    linear-gradient(150deg, #fff1, transparent 45%, #090a0ab5);
}
.fold {
  --composition: linear-gradient(121deg, #242424 9%, #545454 35%, #888 35.3%, #303030 49%, #181818 49.4%, #585858 72%, #292929 72.3%);
}
.aperture {
  --composition: radial-gradient(ellipse at 66% 36%, #222 0 23%, #666 23.5%, #333 26%, #555 37%, #929292 37.6%, #252525 38%, #141414 68%);
}
.horizon {
  --composition: linear-gradient(166deg, #292929, #636363 39%, #898989 48%, #323232 49%, #565656 63%, #292929 64%, #181818);
}
.beam {
  --composition: conic-gradient(from 205deg at 80% 8%, #1c1c1c, #777 17deg, #474747 23deg, #272727 38deg, #1c1c1c 48deg);
}
.phase {
  --composition: radial-gradient(circle at 58% 37%, #282828 0 25%, transparent 26%),
    radial-gradient(circle at 50% 45%, #797979 0 27%, #414141 28%, transparent 30%), linear-gradient(145deg, #333, #191919);
}
.reflection {
  --composition: radial-gradient(ellipse 45% 7% at 38% 59%, #777, transparent),
    repeating-radial-gradient(ellipse 90% 14% at 38% 54%, #353535 0 14%, #4c4c4c 19%, #272727 24%);
}
.arch {
  --composition: radial-gradient(ellipse at 52% 100%, #222 0 39%, #666 40%, #414141 48%, #777 49%, #303030 58%, #202020 59%);
}
.silk {
  --composition: repeating-radial-gradient(ellipse at -30% 130%, #282828 4%, #484848 12%, #777 16%, #383838 20%, #282828 24%);
}
.prism {
  --composition: conic-gradient(from 38deg at 38% 61%, #565656, #2a2a2a 83deg, #737373 84deg, #454545 166deg, #232323 167deg, #414141 270deg, #767676 271deg, #565656);
}
.dunes {
  --composition: radial-gradient(ellipse 95% 72% at 90% 120%, #333 70%, transparent 72%),
    radial-gradient(ellipse 95% 70% at 0% 107%, #555 77%, #757575 80%, transparent 82%), linear-gradient(155deg, #252525, #484848);
}
</style>

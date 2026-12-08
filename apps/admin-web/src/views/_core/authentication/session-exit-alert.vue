<script setup lang="ts">
import { ElAlert, ElButton } from 'element-plus';
import { useAuthStore } from '#/store';
const auth = useAuthStore();
</script>
<template>
  <ElAlert
    v-if="auth.logoutError"
    :title="auth.logoutError"
    type="error"
    :closable="false"
    show-icon
    role="alert"
  >
    <ElButton :loading="auth.logoutLoading" @click="auth.logout(false)"
      >重试退出</ElButton
    >
  </ElAlert>
</template>

<script setup lang="ts">
import { useListDeletion } from '#/composables/use-list-deletion';
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { Page } from '@vben/common-ui';
import { ElAlert, ElButton, ElTable, ElTableColumn, ElTag } from 'element-plus';
import { systemApi, type Department, type DepartmentTree } from '#/api/system';
import DepartmentEditor from './department-editor.vue';
const tree = ref<DepartmentTree[]>([]),
  loading = ref(false),
  error = ref('');
const editor = useTemplateRef<InstanceType<typeof DepartmentEditor>>('editor');
let sequence = 0;
const {
  pending,
  run: deleteItem,
  captureCurrent,
} = useListDeletion({
  request: systemApi.deleteDepartment,
  reload: () => load(),
  invalidate: () => {
    sequence++;
    loading.value = false;
  },
  success: '部门已删除',
});
async function load() {
  const request = ++sequence;
  loading.value = true;
  error.value = '';
  try {
    const current = captureCurrent();
    const result = await systemApi.departments(
      () => current() && request === sequence,
    );
    if (request === sequence) tree.value = result;
  } catch {
    if (request === sequence) {
      error.value = '部门加载失败，请重试';
      tree.value = [];
    }
  } finally {
    if (request === sequence) loading.value = false;
  }
}
async function remove(row: Department) {
  await deleteItem({
    id: row.id,
    version: row.version,
    title: '确认删除部门',
    message: `删除「${row.name}」？有下级部门时无法删除。`,
  });
}
onMounted(load);
onBeforeUnmount(() => sequence++);
</script>
<template>
  <Page>
    <header class="system-heading">
      <div>
        <h1 class="system-title">部门管理</h1>
        <p class="system-description">
          维护最多 5
          层的组织结构。停用仅标记当前部门状态；用户归属与数据范围将在后续阶段接入。
        </p>
      </div>
      <ElButton
        type="primary"
        :disabled="loading || !!error"
        @click="editor?.open()"
        >新增部门</ElButton
      >
    </header>
    <ElAlert
      v-if="error"
      class="system-alert"
      :title="error"
      type="error"
      :closable="false"
      ><ElButton @click="load">重试</ElButton></ElAlert
    >
    <section class="system-panel" aria-label="部门树">
      <div class="system-toolbar">
        <ElButton :loading="loading" @click="load">刷新部门</ElButton>
      </div>
      <ElTable
        v-loading="loading"
        :data="tree"
        row-key="id"
        default-expand-all
        empty-text="暂无部门，请新增根部门"
      >
        <ElTableColumn
          prop="name"
          label="部门名称"
          min-width="220"
          show-overflow-tooltip
        />
        <ElTableColumn
          prop="code"
          label="编码"
          min-width="180"
          show-overflow-tooltip
        />
        <ElTableColumn prop="sort" label="排序" width="90" />
        <ElTableColumn label="状态" width="100"
          ><template #default="{ row }"
            ><ElTag :type="row.enabled ? 'success' : 'info'">{{
              row.enabled ? '启用' : '停用'
            }}</ElTag></template
          ></ElTableColumn
        >
        <ElTableColumn label="操作" min-width="220"
          ><template #default="{ row }"
            ><ElButton link type="primary" @click="editor?.open(row)"
              >编辑</ElButton
            ><ElButton
              link
              type="primary"
              @click="editor?.open(undefined, row.id)"
              >新增下级</ElButton
            ><ElButton
              link
              type="danger"
              :disabled="!!pending"
              :loading="pending === row.id"
              @click="remove(row)"
              >删除</ElButton
            ></template
          ></ElTableColumn
        >
      </ElTable>
    </section>
    <DepartmentEditor ref="editor" :tree="tree" @saved="load" />
  </Page>
</template>
<style scoped src="../system.css"></style>

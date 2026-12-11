<script setup lang="ts">
import { computed, nextTick, reactive, ref, useTemplateRef } from 'vue';
import {
  ElButton,
  ElDialog,
  ElForm,
  ElFormItem,
  ElInput,
  ElInputNumber,
  ElSelect,
  ElOption,
  ElSwitch,
  ElMessage,
  type FormInstance,
  type FormRules,
} from 'element-plus';
import { systemApi, type Department, type DepartmentTree } from '#/api/system';
import { useUnsavedChanges } from '../use-unsaved-changes';
const props = defineProps<{ tree: DepartmentTree[] }>();
const emit = defineEmits<{ saved: [] }>();
const visible = ref(false),
  saving = ref(false),
  current = ref<Department>();
const draft = reactive({
  code: '',
  name: '',
  parentId: '',
  sort: 0,
  enabled: true,
});
const form = useTemplateRef<FormInstance>('form');
const options = computed(() => {
  const rows: { id: string; label: string }[] = [];
  function visit(nodes: DepartmentTree[], depth: number) {
    for (const node of nodes) {
      if (node.id === current.value?.id) continue;
      rows.push({
        id: node.id,
        label: `${'　'.repeat(depth)}${node.name} (${node.code})`,
      });
      visit(node.children, depth + 1);
    }
  }
  visit(props.tree, 0);
  return rows;
});
const rules: FormRules = {
  code: [
    {
      required: true,
      pattern: /^[a-z][a-z0-9_-]{2,63}$/,
      message: '编码为 3–64 位小写字母、数字、横线或下划线，以字母开头',
      trigger: 'blur',
    },
  ],
  name: [
    {
      required: true,
      validator: (_rule, value, callback) =>
        typeof value === 'string' &&
        value.trim().length >= 1 &&
        value.trim().length <= 100
          ? callback()
          : callback(new Error('请输入 1–100 位部门名称')),
      trigger: 'blur',
    },
  ],
};
let initial = '',
  creationKey = '';
const { confirmDiscard } = useUnsavedChanges(
  () => visible.value && initial !== JSON.stringify(draft),
  () => saving.value,
);
function open(row?: Department, parentId: string | null = null) {
  if (saving.value) return;
  current.value = row;
  Object.assign(draft, {
    code: row?.code ?? '',
    name: row?.name ?? '',
    parentId: (row ? row.parentId : parentId) ?? '',
    sort: row?.sort ?? 0,
    enabled: row?.enabled ?? true,
  });
  initial = JSON.stringify(draft);
  creationKey = crypto.randomUUID();
  visible.value = true;
}
async function close(done: () => void) {
  if (saving.value) return;
  if (initial !== JSON.stringify(draft)) {
    if (!(await confirmDiscard('未保存的部门修改将丢失。'))) return;
  }
  done();
}
async function save() {
  if (saving.value) return;
  saving.value = true;
  try {
    if (!(await form.value?.validate().catch(() => false))) {
      saving.value = false;
      await nextTick();
      form.value?.$el.querySelector('.is-error input')?.focus();
      return;
    }
    const fields = {
      name: draft.name.trim(),
      parentId: draft.parentId || null,
      sort: draft.sort,
      enabled: draft.enabled,
    };
    if (current.value)
      await systemApi.updateDepartment(current.value.id, {
        ...fields,
        version: current.value.version,
      });
    else
      await systemApi.createDepartment(
        { ...fields, code: draft.code },
        creationKey,
      );
    visible.value = false;
    ElMessage.success('部门已保存');
    emit('saved');
  } catch {
    /* 统一错误提示，保留草稿和预期版本以便比较。 */
  } finally {
    saving.value = false;
  }
}
defineExpose({ open });
</script>
<template>
  <ElDialog
    v-model="visible"
    :title="current ? '编辑部门' : '新增部门'"
    width="540px"
    :before-close="close"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    @closed="form?.clearValidate()"
  >
    <ElForm
      :disabled="saving"
      ref="form"
      :model="draft"
      :rules="rules"
      label-position="top"
      @submit.prevent="save"
    >
      <ElFormItem label="部门编码" prop="code"
        ><ElInput
          v-model="draft.code"
          :disabled="saving || !!current"
          maxlength="64"
          autocomplete="off"
      /></ElFormItem>
      <ElFormItem label="部门名称" prop="name"
        ><ElInput v-model="draft.name" maxlength="100" autocomplete="off"
      /></ElFormItem>
      <ElFormItem label="上级部门"
        ><ElSelect
          v-model="draft.parentId"
          aria-label="上级部门"
          style="width: 100%"
          filterable
          ><ElOption value="" label="无（根部门）" /><ElOption
            v-for="item in options"
            :key="item.id"
            :value="item.id"
            :label="item.label" /></ElSelect
      ></ElFormItem>
      <ElFormItem label="排序"
        ><ElInputNumber
          v-model="draft.sort"
          aria-label="排序"
          :min="0"
          :max="10000"
          :precision="0"
          :value-on-clear="0"
      /></ElFormItem>
      <ElFormItem label="部门状态"
        ><ElSwitch
          v-model="draft.enabled"
          active-text="启用"
          inactive-text="停用"
      /></ElFormItem>
    </ElForm>
    <template #footer
      ><ElButton :disabled="saving" @click="close(() => (visible = false))"
        >取消</ElButton
      ><ElButton type="primary" :loading="saving" @click="save"
        >保存部门</ElButton
      ></template
    >
  </ElDialog>
</template>

import { uid } from './ids.js';
import { validateCategory } from './validation.js';
import { ValidationError } from './transactions.js';

export function activeCategories(data, type) {
  return data.categories.filter((c) => !c.archived && (!type || c.type === type));
}

export function categoryById(data, id) {
  return data.categories.find((c) => c.id === id) || null;
}

export function isCategoryInUse(data, id) {
  return (
    data.transactions.some((t) => t.categoryId === id) ||
    data.budgets.some((b) => b.categoryId === id) ||
    data.recurrences.some((r) => r.categoryId === id)
  );
}

export function addCategory(data, input) {
  const v = validateCategory(input, { categories: data.categories });
  if (!v.ok) throw new ValidationError(v.errors);
  const cat = { id: uid('cat'), ...v.value, system: false, archived: false };
  return { data: { ...data, categories: [...data.categories, cat] }, category: cat };
}

export function updateCategory(data, id, input) {
  const existing = categoryById(data, id);
  if (!existing) throw new Error('Categoria não encontrada.');
  const v = validateCategory({ ...existing, ...input, type: existing.type }, { categories: data.categories, editingId: id });
  if (!v.ok) throw new ValidationError(v.errors);
  const cat = { ...existing, name: v.value.name, color: v.value.color };
  return { data: { ...data, categories: data.categories.map((c) => (c.id === id ? cat : c)) }, category: cat };
}

export function setCategoryArchived(data, id, archived) {
  return { data: { ...data, categories: data.categories.map((c) => (c.id === id ? { ...c, archived } : c)) } };
}

/** Só permite excluir categorias sem uso; as demais podem ser arquivadas. */
export function deleteCategory(data, id) {
  if (isCategoryInUse(data, id)) throw new Error('Categoria em uso. Arquive-a em vez de excluir.');
  return { data: { ...data, categories: data.categories.filter((c) => c.id !== id) } };
}

import { useHydrated, useRouter } from '@tanstack/react-router';
import { useReducer, useState } from 'react';
import { type AdminPost, deletePostServerFn, upsertPostServerFn } from '../../lib/admin-service.js';
import { ConfirmDialog } from '../layout/confirm-dialog';
import { MarkdownEditor } from '../markdown/markdown-editor';
import { PostEditorMeta, type PostFormState } from './post-editor-meta';

function todayIso(): string {
  return new Date().toISOString();
}

// Editable form fields, kept as one object driven by a reducer. `tags` is a
// real string[] now (the TagInput manages add/remove); no comma-splitting.
type FormAction = {
  [K in keyof PostFormState]: { field: K; value: PostFormState[K] };
}[keyof PostFormState];

function formReducer(state: PostFormState, action: FormAction): PostFormState {
  return { ...state, [action.field]: action.value };
}

function toFormState(post: AdminPost): PostFormState {
  return {
    slug: post.slug,
    title: post.title,
    description: post.description,
    tags: post.tags,
    visibility: post.visibility,
    password: post.password,
    status: post.status,
    publishedAt: post.publishedAt.slice(0, 10),
    body: post.body
  };
}

const EMPTY: AdminPost = {
  slug: '',
  title: '',
  description: '',
  body: '',
  visibility: 'public',
  password: '',
  status: 'published',
  tags: [],
  publishedAt: todayIso()
};

export function PostEditor({
  initial,
  mode,
  allTags = []
}: {
  initial?: AdminPost | null;
  mode: 'new' | 'edit';
  allTags?: string[];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [fields, dispatch] = useReducer(formReducer, initial ?? EMPTY, toFormState);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  function setField<K extends keyof PostFormState>(field: K, value: PostFormState[K]) {
    dispatch({ field, value } as FormAction);
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await upsertPostServerFn({
        data: {
          slug: fields.slug,
          title: fields.title,
          description: fields.description,
          body: fields.body,
          visibility: fields.visibility,
          password: fields.password,
          status: fields.status,
          tags: fields.tags,
          publishedAt: new Date(fields.publishedAt).toISOString()
        }
      });
      await router.navigate({ to: '/admin' });
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setSaving(false);
    }
  }

  async function onDelete() {
    setSaving(true);
    try {
      await deletePostServerFn({ data: { slug: fields.slug } });
      await router.navigate({ to: '/admin' });
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      {/* Before hydration, React can overwrite typed input and submission
          bypasses onSubmit as a native GET. */}
      <fieldset disabled={!hydrated} className='m-0 grid min-w-0 gap-5 border-0 p-0'>
        {error ? (
          <p role='alert' className='my-2.5 text-sm text-destructive'>
            {error}
          </p>
        ) : null}

        <PostEditorMeta fields={fields} mode={mode} allTags={allTags} setField={setField} />

        <section className='grid gap-2'>
          <span className='mb-1.25 block text-xs text-muted-foreground'>
            <span className='text-primary'>▸ </span>
            正文（Markdown）
          </span>
          <MarkdownEditor value={fields.body} onChange={(body) => setField('body', body)} />
        </section>

        <div className='flex items-center gap-3'>
          <button
            type='submit'
            disabled={saving}
            className='cursor-pointer rounded-lg border border-primary bg-primary px-3.5 py-1.75 text-sm text-primary-foreground transition duration-100 hover:brightness-95'
          >
            {saving ? '保存中…' : '保存'}
          </button>
          {mode === 'edit' ? (
            <button
              type='button'
              onClick={() => {
                setConfirmDelete(true);
              }}
              disabled={saving}
              className='cursor-pointer rounded-lg border border-[color-mix(in_srgb,var(--destructive)_45%,transparent)] bg-secondary px-3.5 py-1.75 text-sm text-destructive transition-[border-color,color] duration-100 hover:border-destructive hover:bg-[color-mix(in_srgb,var(--destructive)_10%,transparent)] hover:text-destructive'
            >
              删除
            </button>
          ) : null}
        </div>

        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          command='rm post'
          description={`确定删除文章 “${fields.slug}”？此操作不可恢复。`}
          confirmLabel='delete'
          onConfirm={() => {
            setConfirmDelete(false);
            void onDelete();
          }}
        />
      </fieldset>
    </form>
  );
}

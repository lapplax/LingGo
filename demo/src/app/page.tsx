import registry from '../../../registry.json';
import DemoShowcase from '@/components/DemoShowcase';

const VALID_DOCS = new Set([
  'getting-started',
  'mcp',
  'tokens',
  'logo',
  'buttons',
  'cards',
  'effects',
  'controls',
  'core',
  'addons',
]);

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ doc?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawDoc = Array.isArray(params?.doc) ? params.doc[0] : params?.doc;
  const initialDoc = rawDoc && VALID_DOCS.has(rawDoc) ? rawDoc : undefined;
  return <DemoShowcase version={registry.version} initialDoc={initialDoc} />;
}

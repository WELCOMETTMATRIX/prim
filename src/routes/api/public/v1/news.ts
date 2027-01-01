import { createFileRoute } from '@tanstack/react-router';
import { guarded, news, options } from '@/lib/engine-api.server';
export const Route = createFileRoute('/api/public/v1/news')({ server: { handlers: { OPTIONS: options, GET: () => guarded(news) } } });

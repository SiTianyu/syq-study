import type { MathWorksheet, MathWorksheetItem } from '@syq/shared';

export type WorksheetPart = 'questions' | 'answers';

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

const STYLE = `
  @page { size: A4; margin: 16mm 15mm; }
  * { box-sizing: border-box; }
  body { margin: 0 auto; max-width: 180mm; padding: 16px; color: #000;
         font-family: -apple-system, "PingFang SC", "Songti SC", sans-serif; font-size: 14pt; line-height: 1.7; }
  h1 { margin: 0 0 8px; text-align: center; font-size: 20pt; }
  .fields { display: flex; justify-content: center; gap: 24px; margin-bottom: 16px; }
  h2 { margin: 16px 0 8px; font-size: 14pt; border-bottom: 1px solid #000; break-after: avoid; }
  .question { break-inside: avoid; page-break-inside: avoid; margin-bottom: 12px; }
  .prompt, .solution { white-space: pre-wrap; }
  .workspace { height: 42mm; }
  .solution { color: #333; font-size: 12pt; }
  .print { position: fixed; top: 12px; right: 12px; padding: 8px 20px; font-size: 16px; }
  @media print { body { max-width: none; padding: 0; } .print { display: none; } }
`;

function renderItem(item: MathWorksheetItem, part: WorksheetPart): string {
  const prompt = `<div class="prompt">${item.seq}. ${escapeHtml(item.prompt)}</div>`;
  const below =
    part === 'questions'
      ? '<div class="workspace"></div>'
      : `<div><strong>答案：${escapeHtml(item.expectedAnswer)}</strong></div>` +
        `<div class="solution">${escapeHtml(item.solution)}</div>`;
  return `<section class="question">${prompt}${below}</section>`;
}

export function renderWorksheetHtml(worksheet: MathWorksheet, part: WorksheetPart): string {
  const title = escapeHtml(part === 'answers' ? `${worksheet.title}（答案与解析）` : worksheet.title);

  const body: string[] = [];
  let topic: string | null = null;
  for (const item of worksheet.items) {
    if (item.knowledgePointId !== topic) {
      topic = item.knowledgePointId;
      body.push(`<h2>${escapeHtml(item.topicName)}</h2>`);
    }
    body.push(renderItem(item, part));
  }

  const fields =
    part === 'questions'
      ? '<div class="fields"><span>姓名________</span><span>日期________</span><span>用时________</span></div>'
      : '';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<button type="button" class="print" onclick="window.print()">打印</button>
<h1>${title}</h1>
${fields}
${body.join('\n')}
</body>
</html>
`;
}

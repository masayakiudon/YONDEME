import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paginate, imageName } from '../src/export-pages.ts';
import { renderMarkdown } from '../src/preview.ts';

test('break tags are limited to bare br in prose and tables', () => {
  const html = renderMarkdown('A<br>B<BR/>C\n\n|X|\n|---|\n|one<br />two|\n\n`<br>` \\<br> <br onclick="x">\n\n```\n<br>\n```');
  assert.equal(html.match(/<br>/g)?.length, 3);
  assert.match(html, /one<br>\s*two/);
  assert.doesNotMatch(html, /<br onclick/);
  assert.equal(html.match(/&lt;br&gt;/g)?.length, 3);
});
test('PNG slices are contiguous, protect rows, and carry unused height into the last page', () => {
  const pages = paginate(13200,3000,[2950,5810,8790,11700].map(top=>({top,bottom:top+200})));
  assert.deepEqual(pages.map(p=>p.bottom-p.top),[2950,2860,2980,2910,1500]);
  assert.equal(imageName('Greenhouse',0,5),'Greenhouse_001.png');
  assert.equal(imageName('Greenhouse',0,1),'Greenhouse.png');
  assert.equal(paginate(601,300,[{top:0,bottom:601}]).length,3);
  assert.throws(()=>paginate(500,0,[]));
});
test('PDF reserves repeated header space for a continued table',()=>{
  const header={top:0,bottom:50};
  const pages=paginate(700,300,[],[{top:0,bottom:700,header}]);
  assert.equal(pages[1].header, header);
  assert.equal(pages[1].bottom,550);
});

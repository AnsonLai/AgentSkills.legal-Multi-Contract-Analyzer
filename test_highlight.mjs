import { applyOperationToDocumentXml } from 'https://esm.sh/@ansonlai/docx-redline-js/services/standalone-operation-runner.js';

const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hello world</w:t></w:r></w:p></w:body></w:document>`;

async function run() {
    const op = { type: 'highlight', target: 'Hello world', textToHighlight: 'world', color: 'red' };
    try {
        await applyOperationToDocumentXml(xml, op, 'Author', {}, {});
        console.log('Success with textToHighlight!');
    } catch (e) {
        console.error('Failed with textToHighlight:', e.message);
    }

    const op2 = { type: 'highlight', target: 'Hello world', targetText: 'world', color: 'red' };
    try {
        await applyOperationToDocumentXml(xml, op2, 'Author', {}, {});
        console.log('Success with targetText!');
    } catch (e) {
        console.error('Failed with targetText:', e.message);
    }
}
run();

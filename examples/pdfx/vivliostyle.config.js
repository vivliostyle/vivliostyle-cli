// @ts-check
import { defineConfig } from '@vivliostyle/cli';

export default defineConfig({
  entry: ['manuscript.md'],
  theme: './style.css',
  pdfPostprocess: {
    cmyk: true,
    pdfx: { version: 'X-4', outputIntent: './ps_cmyk.icc' },
  },
  // To label the output as PDF/X-1a:2003 instead, replace pdfPostprocess
  // above with the following.
  // pdfPostprocess: {
  //   cmyk: true,
  //   pdfx: { version: 'X-1a:2003', outputIntent: './ps_cmyk.icc' },
  // },
});

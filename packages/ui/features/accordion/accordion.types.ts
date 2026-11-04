// From the SC-component library (src/features/accordion, ed69d92). Changed: `devTag` prop added.
// Supplied plain-text editorial content; this is not a CMS API response schema.
export interface FaqContentItem {
  question: string;
  answer: string;
}

export interface FaqContent {
  items: FaqContentItem[];
}

export interface AccordionItemData {
  title: string;
  paragraphs: string[];
}

export interface AccordionData {
  items: AccordionItemData[];
}

export interface AccordionProps {
  data: AccordionData;
  /** Dev tags: the site's tagger; nothing is printed when it is absent. */
  devTag?: (component: string) => string;
}

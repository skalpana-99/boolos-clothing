// From the SC-component library (src/features/breadcrumbs, ed69d92). Changed: `devTag` prop added.
export interface BreadcrumbLinkInput {
  label: string;
  href: string;
}

export interface BreadcrumbsInput {
  ancestors: BreadcrumbLinkInput[];
  currentPage: string;
}

export type BreadcrumbItemData =
  | { label: string; href: string; current: false }
  | { label: string; current: true };

export interface BreadcrumbsData {
  items: BreadcrumbItemData[];
}

export interface BreadcrumbsProps {
  breadcrumbs: BreadcrumbsData;
  label?: string;
  /** Dev tags: the site's tagger; nothing is printed when it is absent. */
  devTag?: (component: string) => string;
}

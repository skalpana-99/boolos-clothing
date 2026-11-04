// From the SC-component library (src/features/quantity-stepper, ed69d92). Changed: `devTag` prop added.
export interface QuantityLimits {
  min: number;
  max: number;
}

export interface QuantityStepperInput extends QuantityLimits {
  value: number;
  disabled?: boolean;
}

export interface QuantityStepperData extends QuantityLimits {
  value: number;
  disabled: boolean;
  canDecrease: boolean;
  canIncrease: boolean;
}

export interface QuantityStepperProps {
  id: string;
  quantity: QuantityStepperData;
  label?: string;
  name?: string;
  /** Dev tags: the site's tagger; nothing is printed when it is absent. */
  devTag?: (component: string) => string;
}

export interface QuantityChangeDetail {
  value: number;
}

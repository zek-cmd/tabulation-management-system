"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { GENDER_OPTIONS, normalizeGenderOrder } from "@/lib/gender";

// Every possible order of the three gender groups (Mix before Male before
// Female, Male first, and so on). The admin picks one and that is the order
// the judges see on their live scoring sheet.
const ORDERS = (() => {
  const values = GENDER_OPTIONS.map(option => option.value);
  const result: string[][] = [];
  const walk = (rest: string[], picked: string[]) => {
    if (rest.length === 0) {
      result.push(picked);
      return;
    }
    rest.forEach((value, index) => {
      walk([...rest.slice(0, index), ...rest.slice(index + 1)], [...picked, value]);
    });
  };
  walk(values, []);
  return result;
})();

const labelOf = (value: string) =>
  GENDER_OPTIONS.find(option => option.value === value)?.label ?? value;

interface GenderOrderSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function GenderOrderSelect({ id, value, onChange, disabled }: GenderOrderSelectProps) {
  return (
    <Select value={normalizeGenderOrder(value)} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id}>
        <SelectValue placeholder="Pick the order" />
      </SelectTrigger>
      <SelectContent>
        {ORDERS.map(order => {
          const stored = order.join(",");
          return (
            <SelectItem key={stored} value={stored}>
              {order.map(labelOf).join(" → ")}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}

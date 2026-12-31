import { ChartColumn, ChartSpline } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { businessDestination, businessView } from '@/lib/financial/businessWorkspace';
import { Button } from '@/components/ui/button';

export function FinancialInsightsNav() {
  const [params, setParams] = useSearchParams();
  const { tab } = businessView(params);
  return <nav aria-label="Análises financeiras" className="grid grid-cols-2 gap-2 md:max-w-md">
    {([['fluxo', 'Fluxo de caixa', ChartSpline], ['gestao', 'Visão gerencial', ChartColumn]] as const)
      .map(([key, label, Icon]) => <Button type="button" key={key} aria-current={tab === key ? 'page' : undefined}
        variant={tab === key ? 'default' : 'outline'} className="h-auto min-h-11 whitespace-normal px-1 text-xs sm:text-sm"
        onClick={() => {
          if (key === tab) return;
          setParams(businessDestination(params, key));
          window.scrollTo(0, 0);
        }}>
        <Icon className="h-4 w-4" />{label}
      </Button>)}
  </nav>;
}

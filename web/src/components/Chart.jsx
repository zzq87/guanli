import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([BarChart, LineChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer]);

export default function Chart({ option, height = 260, className = '' }) {
  const ref = useRef(null);
  const inst = useRef(null);
  const shapeRef = useRef({ seriesCount: 0, categoryCount: 0 });
  const rafRef = useRef(0);

  useEffect(() => {
    if (!ref.current) return undefined;
    inst.current = echarts.init(ref.current);
    const ro = new ResizeObserver(() => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        if (inst.current) inst.current.resize();
      });
    });
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      if (inst.current) {
        inst.current.dispose();
        inst.current = null;
      }
      shapeRef.current = { seriesCount: 0, categoryCount: 0 };
    };
  }, []);

  useEffect(() => {
    if (!inst.current || !option) return;
    const series = Array.isArray(option.series) ? option.series.length : option.series ? 1 : 0;
    const xData = option.xAxis && option.xAxis.data;
    const categories = Array.isArray(xData) ? xData.length : 0;
    const prev = shapeRef.current;
    if (prev.seriesCount !== series || prev.categoryCount !== categories) {
      inst.current.clear();
    }
    shapeRef.current = { seriesCount: series, categoryCount: categories };
    inst.current.setOption({ animationDuration: 300, ...option }, { notMerge: false, lazyUpdate: true });
  }, [option]);

  return <div ref={ref} className={className} style={{ height }} />;
}

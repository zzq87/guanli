import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';

export default function Chart({ option, height = 260, className = '' }) {
  const ref = useRef(null);
  const inst = useRef(null);

  useEffect(() => {
    if (!ref.current) return undefined;
    inst.current = echarts.init(ref.current);
    const ro = new ResizeObserver(() => {
      if (inst.current) inst.current.resize();
    });
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      if (inst.current) {
        inst.current.dispose();
        inst.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (inst.current && option) inst.current.setOption(option, true);
  }, [option]);

  return <div ref={ref} className={className} style={{ height }} />;
}

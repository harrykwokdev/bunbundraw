import { ArrowUpRight, Monitor } from 'lucide-react';
import './demo.css';

export function DemoBanner() {
  return (
    <footer className="rf-demo-bar">
      <strong><Monitor size={14} /> 在线演示</strong>
      <span>刷新后重置<span className="rf-demo-info"> · 运行 Agent、上传论文和保存工作流需本地服务</span></span>
      <a href="https://github.com/harrykwokdev/bunbundraw#quick-start" target="_blank" rel="noopener noreferrer">
        本地运行 <ArrowUpRight size={14} />
      </a>
    </footer>
  );
}

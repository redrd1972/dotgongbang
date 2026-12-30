// 보조 도구의 kind → 실제 동작

import { BrushTool, EncloseTool, FigureTool, FillTool, GradientTool } from './draw.js';
import { SelectTool, WandTool } from './select.js';
import { DragZoomTool, HandTool, PickerTool, RotateTool, ZoomTool } from './view-tools.js';
import { MoveTool } from './move.js';
import { TextTool } from './sessions.js';

export function createTools(app) {
  return {
    brush: new BrushTool(app),
    fill: new FillTool(app),
    enclose: new EncloseTool(app),
    gradient: new GradientTool(app),
    figure: new FigureTool(app),
    select: new SelectTool(app),
    wand: new WandTool(app),
    hand: new HandTool(app),
    rotate: new RotateTool(app),
    zoom: new ZoomTool(app),
    dragZoom: new DragZoomTool(app),
    picker: new PickerTool(app),
    move: new MoveTool(app),
    text: new TextTool(app),
  };
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// FIX: Error on line 6: Cannot find name 'React'. Import React and hooks.
import React, { useState, useRef, useCallback } from 'react';
// FIX: Error on line 239: Cannot find name 'ReactDOM'. Import ReactDOM.
import ReactDOM from 'react-dom/client';

// FIX: Errors on line 7: Property 'pdfjsLib'/'PDFLib' does not exist on type 'Window'.
// Declare properties on window to resolve TypeScript errors.
declare global {
  interface Window {
    pdfjsLib: any;
    PDFLib: any;
  }
}

const { pdfjsLib, PDFLib } = window;

// Define an interface for redaction rectangles for better type safety
interface RedactionRect {
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

// Helper to convert hex color string to an RGB object for pdf-lib
const hexToRgb = (hex: string) => {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
      r: parseInt(result[1], 16) / 255,
      g: parseInt(result[2], 16) / 255,
      b: parseInt(result[3], 16) / 255,
    } : { r: 0, g: 0, b: 0 }; // Default to black if parse fails
};

// FIX: Error on line 319: Property 'key' does not exist on type '{...}'.
// By defining props with a named interface, TypeScript can better infer
// the component signature and correctly handle special props like `key`.
interface LinedRedactionProps {
    rect: RedactionRect;
    lineColor: string;
    lineThickness: number;
    lineSpacing: number;
}

// Component to render the lined redaction area
// FIX: Explicitly type LinedRedaction as a React.FC to ensure TypeScript correctly handles special props like 'key', resolving the assignment error on line 340.
const LinedRedaction: React.FC<LinedRedactionProps> = ({ rect, lineColor, lineThickness, lineSpacing }) => {
    const lines = [];
    const numLines = Math.floor(rect.height / lineSpacing);
    for (let i = 0; i < numLines; i++) {
        lines.push(
            <div
                key={i}
                className="redaction-line"
                style={{
                    top: i * lineSpacing,
                    height: `${lineThickness}px`,
                    backgroundColor: lineColor,
                }}
            />
        );
    }

    return (
        <div
            className="redaction-area"
            style={{
                left: rect.x,
                top: rect.y,
                width: rect.width,
                height: rect.height,
                backgroundColor: 'white',
            }}
        >
            {lines}
        </div>
    );
};


const App = () => {
  const [file, setFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState('');
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [pages, setPages] = useState<{ dataUrl: string; width: number; height: number }[]>([]);
  // FIX: Error on line 140: Property 'forEach' does not exist on type 'unknown'.
  // Add type to redactions state.
  const [redactions, setRedactions] = useState<Record<number, RedactionRect[]>>({});
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number, y: number, pageIndex: number } | null>(null);
  const [currentRect, setCurrentRect] = useState<RedactionRect | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('');

  const [lineColor, setLineColor] = useState('#000000');
  const [lineThickness, setLineThickness] = useState(1);
  const [lineSpacing, setLineSpacing] = useState(20);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);

  const renderPages = useCallback(async (pdf: any) => {
    setLoadingMessage('Rendering PDF pages...');
    const renderedPages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 1.5 });
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      canvas.height = viewport.height;
      canvas.width = viewport.width;

      if (context) {
        await page.render({ canvasContext: context, viewport: viewport }).promise;
        renderedPages.push({
          dataUrl: canvas.toDataURL(),
          width: canvas.width,
          height: canvas.height,
        });
      }
    }
    setPages(renderedPages);
    setPdfDoc(pdf);
    setIsLoading(false);
  }, []);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.target.files?.[0];
    if (selectedFile && selectedFile.type === 'application/pdf') {
      setIsLoading(true);
      setLoadingMessage('Loading PDF...');
      setFile(selectedFile);
      setFileName(selectedFile.name);
      setPages([]);
      setRedactions({});
      
      const fileReader = new FileReader();
      fileReader.onload = async (e) => {
        // FIX: Error on line 59: Argument of type 'string | ArrayBuffer' is not assignable to parameter of type 'ArrayBufferLike'.
        // Check for ArrayBuffer to fix type error with Uint8Array.
        const result = e.target?.result;
        if (result instanceof ArrayBuffer) {
            const typedarray = new Uint8Array(result);
            try {
                const loadingTask = pdfjsLib.getDocument(typedarray);
                const pdf = await loadingTask.promise;
                await renderPages(pdf);
            } catch (error) {
                console.error('Error loading PDF:', error);
                alert('Failed to load the PDF file. It might be corrupted or protected.');
                setIsLoading(false);
            }
        }
      };
      fileReader.readAsArrayBuffer(selectedFile);
    }
  };
  
  const getCoords = (e: React.MouseEvent) => {
      const target = (e.target as HTMLElement).closest('.pdf-page-container');
      if (!target || !viewerRef.current) return null;
      
      const pageIndex = parseInt((target as HTMLElement).dataset.pageNumber!, 10);
      const rect = target.getBoundingClientRect();
      
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      return { x, y, pageIndex };
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    const coords = getCoords(e);
    if (!coords) return;
    setIsDragging(true);
    setDragStart(coords);
    setCurrentRect({ ...coords, width: 0, height: 0 });
  };
  
  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || !dragStart) return;
    const coords = getCoords(e);
    if (!coords || coords.pageIndex !== dragStart.pageIndex) return;
    
    const width = Math.abs(coords.x - dragStart.x);
    const height = Math.abs(coords.y - dragStart.y);
    const left = Math.min(coords.x, dragStart.x);
    const top = Math.min(coords.y, dragStart.y);

    setCurrentRect({ pageIndex: dragStart.pageIndex, x: left, y: top, width, height });
  };
  
  const handleMouseUp = () => {
    if (isDragging && currentRect && currentRect.width > 5 && currentRect.height > 5) {
      setRedactions(prev => ({
        ...prev,
        [currentRect.pageIndex]: [...(prev[currentRect.pageIndex] || []), currentRect],
      }));
    }
    setIsDragging(false);
    setDragStart(null);
    setCurrentRect(null);
  };

  const handleSave = async () => {
    if (!file) return;

    setIsLoading(true);
    setLoadingMessage('Applying redactions and saving...');

    const existingPdfBytes = await file.arrayBuffer();
    const pdfDocToSave = await PDFLib.PDFDocument.load(existingPdfBytes);
    const pdfPages = pdfDocToSave.getPages();

    const lnColor = hexToRgb(lineColor);

    Object.entries(redactions).forEach(([pageIndexStr, rects]) => {
      const pageIndex = parseInt(pageIndexStr, 10);
      const page = pdfPages[pageIndex];
      const renderedPage = pages[pageIndex];
      const { width: pageWidth, height: pageHeight } = page.getSize();
      
      const scaleX = pageWidth / renderedPage.width;
      const scaleY = pageHeight / renderedPage.height;
      
      const scaledLineSpacing = lineSpacing * scaleY;

      // FIX: Cast `rects` to `RedactionRect[]` to resolve error calling `forEach` on an `unknown` type.
      (rects as RedactionRect[]).forEach(rect => {
        // Step 1: Draw a white rectangle to cover the original content
        page.drawRectangle({
          x: rect.x * scaleX,
          y: pageHeight - (rect.y * scaleY) - (rect.height * scaleY),
          width: rect.width * scaleX,
          height: rect.height * scaleY,
          color: PDFLib.rgb(1, 1, 1), // White
        });
        
        // Step 2: Draw lines over the white rectangle
        const numLines = Math.floor((rect.height * scaleY) / scaledLineSpacing);
        for (let i = 0; i < numLines; i++) {
            const lineY = pageHeight - (rect.y * scaleY) - (i * scaledLineSpacing);
            page.drawLine({
                start: { x: rect.x * scaleX, y: lineY },
                end: { x: (rect.x + rect.width) * scaleX, y: lineY },
                thickness: lineThickness,
                color: PDFLib.rgb(lnColor.r, lnColor.g, lnColor.b),
            });
        }
      });
    });

    const pdfBytes = await pdfDocToSave.save();
    
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `lined_${fileName}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    setIsLoading(false);
  };

  return (
    <div className="app-container">
      <header className="app-header">
        <h1>PDF Redactor</h1>
        <div className="header-controls">
          <div className="redaction-settings">
            <label>
              Line Color:
              <input type="color" value={lineColor} onChange={(e) => setLineColor(e.target.value)} />
            </label>
            <label>
              Thickness:
              <input type="number" min="1" value={lineThickness} onChange={(e) => setLineThickness(parseInt(e.target.value, 10))} />
              px
            </label>
            <label>
              Spacing:
              <input type="number" min="1" value={lineSpacing} onChange={(e) => setLineSpacing(parseInt(e.target.value, 10))} />
              px
            </label>
          </div>
          <input
            type="file"
            accept=".pdf"
            onChange={handleFileChange}
            className="upload-input"
            ref={fileInputRef}
          />
          <button className="button" onClick={() => fileInputRef.current?.click()}>
            Upload PDF
          </button>
          <button className="button" onClick={handleSave} disabled={!file || Object.keys(redactions).length === 0}>
            Save & Download
          </button>
        </div>
      </header>
      <main className="main-content">
        {isLoading && (
          <div className="loader-overlay">
            <div className="spinner"></div>
            <p>{loadingMessage}</p>
          </div>
        )}
        {!file ? (
          <div className="upload-placeholder">
            <h2>Securely Add Lines to Your PDFs</h2>
            <p>1. Upload your PDF document.</p>
            <p>2. Drag your cursor over an area to draw lines for writing.</p>
            <p>3. Download your edited file.</p>
          </div>
        ) : (
          <div 
            className="pdf-viewer" 
            ref={viewerRef}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
          >
            {pages.map((page, index) => (
              <div 
                key={index} 
                className="pdf-page-container" 
                data-page-number={index}
                style={{ width: page.width, height: page.height }}
              >
                <img src={page.dataUrl} className="pdf-page-canvas" alt={`Page ${index + 1}`} />
                {(redactions[index] || []).map((rect, i) => (
                    <LinedRedaction 
                        key={i}
                        rect={rect}
                        lineColor={lineColor}
                        lineThickness={lineThickness}
                        lineSpacing={lineSpacing}
                    />
                ))}
                {currentRect && currentRect.pageIndex === index && (
                    <LinedRedaction
                        rect={currentRect}
                        lineColor={lineColor}
                        lineThickness={lineThickness}
                        lineSpacing={lineSpacing}
                    />
                )}
              </div>
            ))}
          </div>
        )}
      </main>
      <footer className="app-footer">
        <p>Created by: Phạm Hùng Cường - Teacher at Bình Minh High School, Ninh Bình</p>
      </footer>
    </div>
  );
};

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);
root.render(<App />);

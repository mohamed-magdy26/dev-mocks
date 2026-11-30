import { describe, expect, it } from 'vitest'
import { findRenderStatements, listRelativeImports, parseSource, wrapRender } from './ast.js'

const lf = (lines: string[]) => lines.join('\n')
const crlf = (lines: string[]) => lines.join('\r\n')

function wrap(code: string): string {
  const ast = parseSource(code)
  const [statement] = findRenderStatements(ast)
  return wrapRender(code, ast, statement)
}

describe('wrapRender', () => {
  it('wraps a chained createRoot(...).render(...) call', () => {
    const input = lf([
      "import React from 'react';",
      "import ReactDOM from 'react-dom/client';",
      "import App from './App';",
      "import './index.css';",
      '',
      "const rootElement = document.getElementById('root');",
      '',
      'ReactDOM.createRoot(rootElement!).render(',
      '  <React.StrictMode>',
      '    <App />',
      '  </React.StrictMode>',
      ');',
      '',
    ])
    expect(wrap(input)).toBe(
      lf([
        "import { startDevMocks } from 'dev-mocks';",
        "import React from 'react';",
        "import ReactDOM from 'react-dom/client';",
        "import App from './App';",
        "import './index.css';",
        '',
        "const rootElement = document.getElementById('root');",
        '',
        'startDevMocks().then(() => {',
        '  ReactDOM.createRoot(rootElement!).render(',
        '    <React.StrictMode>',
        '      <App />',
        '    </React.StrictMode>',
        '  );',
        '});',
        '',
      ]),
    )
  })

  it('wraps root.render(...) and keeps CRLF line endings and double quotes', () => {
    const input = crlf([
      'import React from "react";',
      'import ReactDOM from "react-dom/client";',
      'import App from "./App";',
      'import reportWebVitals from "./reportWebVitals";',
      '',
      'const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);',
      'root.render(',
      '  <React.StrictMode>',
      '    <App isStandalone />',
      '  </React.StrictMode>,',
      ');',
      '',
      'reportWebVitals();',
      '',
    ])
    expect(wrap(input)).toBe(
      crlf([
        'import { startDevMocks } from "dev-mocks";',
        'import React from "react";',
        'import ReactDOM from "react-dom/client";',
        'import App from "./App";',
        'import reportWebVitals from "./reportWebVitals";',
        '',
        'const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);',
        'startDevMocks().then(() => {',
        '  root.render(',
        '    <React.StrictMode>',
        '      <App isStandalone />',
        '    </React.StrictMode>,',
        '  );',
        '});',
        '',
        'reportWebVitals();',
        '',
      ]),
    )
  })

  it('wraps a render call inside an if block, in a file without semicolons', () => {
    const input = lf([
      'import ReactDOM from "react-dom/client"',
      'import App from "./App"',
      '',
      'const rootEl = document.getElementById("root")',
      'if (rootEl) {',
      '  const root = ReactDOM.createRoot(rootEl)',
      '  root.render(<App />)',
      '}',
      '',
    ])
    expect(wrap(input)).toBe(
      lf([
        'import { startDevMocks } from "dev-mocks"',
        'import ReactDOM from "react-dom/client"',
        'import App from "./App"',
        '',
        'const rootEl = document.getElementById("root")',
        'if (rootEl) {',
        '  const root = ReactDOM.createRoot(rootEl)',
        '  startDevMocks().then(() => {',
        '    root.render(<App />)',
        '  })',
        '}',
        '',
      ]),
    )
  })

  it('indents with a tab when the file is indented with tabs', () => {
    const input = lf([
      "import { createRoot } from 'react-dom/client';",
      '',
      'function main() {',
      '\tconsole.log("ready");',
      '}',
      '',
      'createRoot(document.getElementById("root")!).render(',
      '\t<App />',
      ');',
      '',
    ])
    const output = wrap(input)
    expect(output).toContain('startDevMocks().then(() => {\n\tcreateRoot(')
    expect(output).not.toContain('\n  createRoot(')
  })

  it('ignores a block comment when measuring the indentation', () => {
    // The second line of a JSDoc comment starts with one space before its `*`. Measuring that line
    // would indent the wrapped call by a single space, in a file indented with four.
    const input = lf([
      "import { createRoot } from 'react-dom/client';",
      '',
      '/**',
      ' * Starts the app.',
      ' */',
      'function ready() {',
      '    console.log("ready");',
      '}',
      '',
      'createRoot(document.getElementById("root")!).render(',
      '    <App />',
      ');',
      '',
    ])
    const output = wrap(input)
    expect(output).toContain('startDevMocks().then(() => {\n    createRoot(')
    expect(output).not.toContain('\n createRoot(')
  })

  it('ignores a tab typed inside a template string when measuring the indentation', () => {
    const input = lf([
      "import { createRoot } from 'react-dom/client';",
      '',
      'const help = `usage:',
      '\tdev-mocks init`;',
      '',
      'createRoot(document.getElementById("root")!).render(',
      '  <App />',
      ');',
      '',
    ])
    const output = wrap(input)
    expect(output).toContain('startDevMocks().then(() => {\n  createRoot(')
    expect(output).not.toContain('\n\tcreateRoot(')
  })

  it('leaves the lines inside a multi-line template string alone', () => {
    const input = lf([
      "import { createRoot } from 'react-dom/client';",
      '',
      'createRoot(document.getElementById("root")!).render(',
      '  <pre>{`line one',
      'line two`}</pre>',
      ');',
      '',
    ])
    expect(wrap(input)).toContain('\nline two`}</pre>')
  })

  it('places the import between package imports in alphabetical order', () => {
    const input = lf([
      "import { Button } from 'antd';",
      "import { createRoot } from 'react-dom/client';",
      "import App from './App';",
      '',
      "createRoot(document.getElementById('root')!).render(<App />);",
      '',
    ])
    expect(wrap(input).split('\n').slice(0, 4)).toEqual([
      "import { Button } from 'antd';",
      "import { startDevMocks } from 'dev-mocks';",
      "import { createRoot } from 'react-dom/client';",
      "import App from './App';",
    ])
  })

  it('places the import after the last package import when every package sorts before it', () => {
    const input = lf([
      "import axios from 'axios';",
      "import { clsx } from 'clsx';",
      "import App from './App';",
      '',
      "createRoot(document.getElementById('root')!).render(<App />);",
      '',
    ])
    expect(wrap(input).split('\n').slice(0, 4)).toEqual([
      "import axios from 'axios';",
      "import { clsx } from 'clsx';",
      "import { startDevMocks } from 'dev-mocks';",
      "import App from './App';",
    ])
  })

  it('keeps a comment line attached to the import it describes', () => {
    const input = lf([
      "import { Button } from 'antd';",
      '// Concurrent rendering root.',
      "import { createRoot } from 'react-dom/client';",
      '',
      "createRoot(document.getElementById('root')!).render(<App />);",
      '',
    ])
    expect(wrap(input).split('\n').slice(0, 4)).toEqual([
      "import { Button } from 'antd';",
      "import { startDevMocks } from 'dev-mocks';",
      '// Concurrent rendering root.',
      "import { createRoot } from 'react-dom/client';",
    ])
  })

  it('keeps a header pragma above every statement', () => {
    const input = lf([
      '// @ts-nocheck',
      "import { createRoot } from 'react-dom/client';",
      '',
      "createRoot(document.getElementById('root')!).render(<App />);",
      '',
    ])
    expect(wrap(input).split('\n').slice(0, 3)).toEqual([
      '// @ts-nocheck',
      "import { startDevMocks } from 'dev-mocks';",
      "import { createRoot } from 'react-dom/client';",
    ])
  })

  it('keeps a license header and its blank line above the new import', () => {
    const input = lf([
      '/** Copyright Example Ltd. */',
      '',
      "import { createRoot } from 'react-dom/client';",
      '',
      "createRoot(document.getElementById('root')!).render(<App />);",
      '',
    ])
    expect(wrap(input).split('\n').slice(0, 4)).toEqual([
      '/** Copyright Example Ltd. */',
      '',
      "import { startDevMocks } from 'dev-mocks';",
      "import { createRoot } from 'react-dom/client';",
    ])
  })

  it('does not climb over a comment separated from the import by a blank line', () => {
    const input = lf([
      "import { Button } from 'antd';",
      '// Rendering.',
      '',
      "import { createRoot } from 'react-dom/client';",
      '',
      "createRoot(document.getElementById('root')!).render(<App />);",
      '',
    ])
    expect(wrap(input).split('\n').slice(0, 5)).toEqual([
      "import { Button } from 'antd';",
      '// Rendering.',
      '',
      "import { startDevMocks } from 'dev-mocks';",
      "import { createRoot } from 'react-dom/client';",
    ])
  })

  it('leaves a comment at the end of the previous import on its own line', () => {
    const input = lf([
      "import axios from 'axios'; // http",
      "import App from './App';",
      '',
      "createRoot(document.getElementById('root')!).render(<App />);",
      '',
    ])
    expect(wrap(input).split('\n').slice(0, 3)).toEqual([
      "import axios from 'axios'; // http",
      "import { startDevMocks } from 'dev-mocks';",
      "import App from './App';",
    ])
  })
})

describe('findRenderStatements', () => {
  it('finds a render call on a named createRoot import', () => {
    const ast = parseSource(
      lf([
        'import { createRoot } from "react-dom/client";',
        'import App from "./App.tsx";',
        '',
        'createRoot(document.getElementById("root")!).render(<App />);',
      ]),
    )
    expect(findRenderStatements(ast).map((statement) => statement.line)).toEqual([4])
  })

  it('ignores the React 17 ReactDOM.render(...) call', () => {
    const ast = parseSource(lf(['import ReactDOM from "react-dom";', 'ReactDOM.render(<App />, document.getElementById("root"));']))
    expect(findRenderStatements(ast)).toEqual([])
  })

  it('returns every render call when a file has two roots', () => {
    const ast = parseSource(
      lf([
        'import ReactDOM from "react-dom/client";',
        'const app = ReactDOM.createRoot(document.getElementById("app")!);',
        'const modal = ReactDOM.createRoot(document.getElementById("modal")!);',
        'app.render(<App />);',
        'modal.render(<Modal />);',
      ]),
    )
    expect(findRenderStatements(ast).map((statement) => statement.line)).toEqual([4, 5])
  })
})

describe('listRelativeImports', () => {
  it('returns the side-effect import of a bootstrap file', () => {
    expect(listRelativeImports(parseSource('import "./bootstrap";\n'))).toEqual(['./bootstrap'])
  })

  it('returns static and dynamic relative imports in order and skips packages', () => {
    const ast = parseSource(
      lf([
        'import React from "react";',
        'import { loadAppConfig } from "./app.config";',
        '',
        'loadAppConfig()',
        '  .catch(() => {})',
        '  .finally(() => import("./bootstrap"));',
      ]),
    )
    expect(listRelativeImports(ast)).toEqual(['./app.config', './bootstrap'])
  })
})

describe('parseSource', () => {
  it('parses an angle-bracket cast in a .ts file', () => {
    const code = 'const el = <HTMLElement>document.getElementById("root");\n'
    expect(() => parseSource(code, 'src/main.ts')).not.toThrow()
  })
})

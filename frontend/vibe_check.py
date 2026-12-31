import os
import re

# Check for common vibe coding issues in TypeScript/React files
issues = []

for root, dirs, files in os.walk('.'):
    dirs[:] = [d for d in dirs if d not in ('node_modules', '.git', 'dist', 'build', '.opencode')]
    for f in files:
        if f.endswith(('.ts', '.tsx')):
            path = os.path.join(root, f)
            try:
                with open(path, 'r', encoding='utf-8') as fp:
                    content = fp.read()
                
                lines = content.split('\n')
                
                for i, line in enumerate(lines, 1):
                    # Check for 'any' type usage
                    if ': any' in line or ' as any' in line or '<any>' in line:
                        issues.append(f'{path}:{i} - Uses "any" type')
                    
                    # Check for console.log in production code
                    if 'console.log(' in line and 'test' not in path.lower():
                        issues.append(f'{path}:{i} - console.log in production code')
                    
                    # Check for TODO/FIXME/HACK comments
                    if any(k in line.upper() for k in ['TODO', 'FIXME', 'HACK']):
                        issues.append(f'{path}:{i} - TODO/FIXME/HACK comment')
                    
                    # Check for missing error handling in async functions
                    if 'async ' in line and 'try' not in content[max(0, content.find(line)):content.find(line)+200]:
                        # Check next ~10 lines for try/catch
                        next_lines = '\n'.join(lines[i:i+10])
                        if 'try' not in next_lines and 'catch' not in next_lines and 'await ' in next_lines:
                            issues.append(f'{path}:{i} - Async function may lack error handling')
                    
                    # Check for inline styles (style={{}})
                    if 'style={{' in line:
                        issues.append(f'{path}:{i} - Inline styles (consider Tailwind)')
                    
                    # Check for dangerouslySetInnerHTML
                    if 'dangerouslySetInnerHTML' in line:
                        issues.append(f'{path}:{i} - dangerouslySetInnerHTML (XSS risk)')
                    
                    # Check for missing key prop in map
                    if '.map(' in line and 'key=' not in line and 'return' not in line:
                        # Check next few lines
                        next_chunk = '\n'.join(lines[i:i+5])
                        if 'key=' not in next_chunk:
                            issues.append(f'{path}:{i} - .map() may be missing key prop')
                    
                    # Check for React.FC usage (discouraged)
                    if 'React.FC' in line or 'FC<' in line:
                        issues.append(f'{path}:{i} - Uses React.FC (consider plain function component)')
                    
                    # Check for useEffect without cleanup
                    if 'useEffect(' in line:
                        # Check if cleanup function returned
                        next_chunk = '\n'.join(lines[i:i+15])
                        if 'return' not in next_chunk and ('addEventListener' in next_chunk or 'setInterval' in next_chunk or 'setTimeout' in next_chunk):
                            issues.append(f'{path}:{i} - useEffect may need cleanup function')
                    
                    # Check for magic numbers
                    magic_numbers = re.findall(r'\b\d{3,}\b|\b[5-9]\d{2}\b', line)
                    for num in magic_numbers:
                        if int(num) > 100 and num not in ['1000', '2000', '3000', '5000', '10000']:
                            issues.append(f'{path}:{i} - Magic number: {num}')
                    
                    # Check for long functions (more than 50 lines between { and })
                    # This is a rough check
                    
                    # Check for nested ternaries
                    if line.count('?') > 2 and line.count(':') > 2:
                        issues.append(f'{path}:{i} - Complex nested ternary')
                    
                    # Check for barrel file exports (index.ts re-exporting)
                    if 'export * from' in line:
                        issues.append(f'{path}:{i} - Barrel export (consider direct imports)')
                        
            except Exception as e:
                pass

# Group by file
by_file = {}
for issue in issues:
    file = issue.split(':')[0]
    if file not in by_file:
        by_file[file] = []
    by_file[file].append(issue)

for file, file_issues in sorted(by_file.items()):
    print(f'\n=== {file} ({len(file_issues)} issues) ===')
    for issue in file_issues[:20]:  # Limit to 20 per file
        print(f'  {issue}')
    if len(file_issues) > 20:
        print(f'  ... and {len(file_issues) - 20} more')

print(f'\nTotal issues: {len(issues)} across {len(by_file)} files')
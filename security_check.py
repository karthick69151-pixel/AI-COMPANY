import ast
import os

# Check for common security issues
issues = []

for root, dirs, files in os.walk('.'):
    dirs[:] = [d for d in dirs if d not in ('__pycache__', '.pytest_cache', 'tests')]
    for f in files:
        if f.endswith('.py'):
            path = os.path.join(root, f)
            try:
                with open(path, 'r', encoding='utf-8') as fp:
                    content = fp.read()
                tree = ast.parse(content)
                
                # Check for hardcoded secrets
                for node in ast.walk(tree):
                    if isinstance(node, ast.Assign):
                        for target in node.targets:
                            if isinstance(target, ast.Name):
                                name = target.id.lower()
                                if any(k in name for k in ['secret', 'key', 'password', 'token', 'api_key']):
                                    if isinstance(node.value, ast.Constant) and node.value.value:
                                        issues.append(f'{path}:{node.lineno} - Possible hardcoded secret: {target.id}')
                
                # Check for SQL injection risks (f-string in execute)
                if '.execute(f' in content:
                    issues.append(f'{path} - Possible SQL concatenation with f-string')
                    
                # Check for eval/exec
                if 'eval(' in content or 'exec(' in content:
                    issues.append(f'{path} - Uses eval/exec')
                    
            except Exception as e:
                pass

for issue in issues:
    print(issue)
print('Total issues: ' + str(len(issues)))
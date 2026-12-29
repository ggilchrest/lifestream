import {strict as assert} from 'node:assert';
import ts from 'typescript';

// Both partial shells execute the real context reader. Neighbouring
// statements, especially page lifecycle listeners, belong to the full app.
export function dailyContextDeclaration(source){
 const file=ts.createSourceFile('app.js',source,ts.ScriptTarget.Latest,false,ts.ScriptKind.JS);
 const matches=file.statements.filter(statement=>ts.isVariableStatement(statement)&&
  statement.declarationList.declarations.some(d=>ts.isIdentifier(d.name)&&d.name.text==='context'));
 assert.equal(matches.length,1,'Expected one top-level Daily context declaration');
 const {declarationList}=matches[0];
 assert.ok(declarationList.flags&ts.NodeFlags.Const);
 assert.equal(declarationList.declarations.length,1);
 assert.ok(ts.isArrowFunction(declarationList.declarations[0].initializer));
 return matches[0].getText(file);
}

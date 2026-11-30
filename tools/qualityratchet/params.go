package main

import (
	"fmt"
	"go/ast"
	"go/token"
)

// paramLimit is the parameter count at which a production function is listed: eight or more, receiver excluded, a
// variadic parameter as one and `a, b int` as two. A long list of same-typed values is where a swapped argument still
// compiles. Function literals count like declarations, so a closure cannot take the long list instead.
const paramLimit = 8

type paramMetric struct {
	Name   string `json:"name"` // path:line function, for the report; the baseline stores only the count
	Params int    `json:"params"`
}

func countLongParams(fset *token.FileSet, file *ast.File, filePath string, result *measurement) {
	ast.Inspect(file, func(node ast.Node) bool {
		var signature *ast.FuncType
		name := "func literal"
		switch function := node.(type) {
		case *ast.FuncDecl:
			signature, name = function.Type, functionName(function)
		case *ast.FuncLit:
			signature = function.Type
		default:
			return true
		}
		count := 0
		for _, field := range signature.Params.List {
			count += max(1, len(field.Names)) // an unnamed parameter is one
		}
		if count >= paramLimit {
			result.LongParamFunctions = append(result.LongParamFunctions, paramMetric{
				Name:   fmt.Sprintf("%s:%d %s", filePath, fset.Position(node.Pos()).Line, name),
				Params: count,
			})
		}
		return true
	})
}

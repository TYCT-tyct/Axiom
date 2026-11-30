package main

import (
	"fmt"
	"go/ast"
	"go/token"
)

// paramLimit is the parameter count at which a production function is listed: eight or more, receiver excluded, a
// variadic parameter as one and `a, b int` as two. A long list of same-typed values is where a swapped argument still
// compiles.
const paramLimit = 8

type paramMetric struct {
	Name   string `json:"name"` // path:line function, for the report; the baseline stores only the count
	Params int    `json:"params"`
}

func countLongParams(fset *token.FileSet, function *ast.FuncDecl, filePath string, result *measurement) {
	count := 0
	for _, field := range function.Type.Params.List {
		count += max(1, len(field.Names)) // an unnamed parameter is one
	}
	if count >= paramLimit {
		result.LongParamFunctions = append(result.LongParamFunctions, paramMetric{
			Name:   fmt.Sprintf("%s:%d %s", filePath, fset.Position(function.Pos()).Line, functionName(function)),
			Params: count,
		})
	}
}

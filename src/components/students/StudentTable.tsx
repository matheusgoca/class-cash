import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Edit2, Trash2, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import { format } from 'date-fns';
import { formatCurrency } from '@/lib/calculations';
import { CLASS_REFERENCE_LABEL, type StudentTuitionView } from '@/lib/studentTuition';
import { ptBR } from 'date-fns/locale';

const PAGE_SIZE = 10;

interface Student {
  id: string;
  full_name: string;
  email?: string;
  phone?: string;
  birth_date: string;
  enrollment_date?: string;
  guardian_contact?: string;
  enrollment_class_id?: string;
  enrollment_class_name?: string;
  /** Item I: valor do contrato vigente ou referência da turma; calculado em Students.tsx. Os campos legados do cadastro do aluno não são mais exibidos. */
  tuition?: StudentTuitionView;
  status: 'active' | 'inactive';
  /** Só `false` libera Excluir; ausente ou `true` = tem (ou pode ter) vínculo: oferece Inativar. */
  hasHistory?: boolean;
}

interface StudentTableProps {
  students: Student[];
  classes: any[];
  onEdit: (student: Student) => void;
  onDelete: (studentId: string) => void;
  onInactivate?: (studentId: string) => void;
  /** false = perfil que não pode excluir nem inativar. */
  canRemove?: boolean;
  searchTerm: string;
  onSearchChange: (term: string) => void;
  classFilter: string;
  onClassFilterChange: (classId: string) => void;
}

export const StudentTable: React.FC<StudentTableProps> = ({
  students,
  classes,
  onEdit,
  onDelete,
  onInactivate,
  canRemove = true,
  searchTerm,
  onSearchChange,
  classFilter,
  onClassFilterChange,
}) => {
  const [deleteStudentId, setDeleteStudentId] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const totalPages = Math.max(1, Math.ceil(students.length / PAGE_SIZE));
  const paginated = students.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const getStatusColor = (status: string) => {
    return status === 'active' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800';
  };

  const getClassName = (student: Student) => {
    return student.enrollment_class_name || 'Sem turma';
  };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
          <Input
            placeholder="Buscar por nome..."
            value={searchTerm}
            onChange={(e) => onSearchChange(e.target.value)}
            className="pl-10"
          />
        </div>
        <Select value={classFilter} onValueChange={onClassFilterChange}>
          <SelectTrigger className="w-full sm:w-[200px]">
            <SelectValue placeholder="Filtrar por turma" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as turmas</SelectItem>
            {classes.map((cls) => (
              <SelectItem key={cls.id} value={cls.id}>
                {cls.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Table */}
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nome</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Telefone</TableHead>
              <TableHead>Data de Nascimento</TableHead>
              <TableHead>Mensalidade</TableHead>
              <TableHead>Turma</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {students.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                    Nenhum aluno encontrado
                  </TableCell>
                </TableRow>
            ) : (
              paginated.map((student) => (
                <TableRow key={student.id}>
                  <TableCell className="font-medium">{student.full_name}</TableCell>
                  <TableCell>{student.email || '-'}</TableCell>
                  <TableCell>{student.phone || '-'}</TableCell>
                  <TableCell>
                    {student.birth_date
                      ? (() => { const [y,m,d] = student.birth_date.split('-').map(Number); return format(new Date(y, m-1, d), 'dd/MM/yyyy', { locale: ptBR }); })()
                      : '-'}
                  </TableCell>
                  <TableCell>
                    {student.tuition?.kind === 'contract' && formatCurrency(student.tuition.value)}
                    {student.tuition?.kind === 'class_reference' && (
                      <span className="text-muted-foreground">
                        {formatCurrency(student.tuition.value)}{' '}
                        <span className="text-xs" title={CLASS_REFERENCE_LABEL}>(ref. turma, meio período)</span>
                      </span>
                    )}
                    {(!student.tuition || student.tuition.kind === 'none') && '—'}
                  </TableCell>
                  <TableCell>{getClassName(student)}</TableCell>
                  <TableCell>
                    <Badge className={getStatusColor(student.status)}>
                      {student.status === 'active' ? 'Ativo' : 'Inativo'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onEdit(student)}
                      >
                        <Edit2 className="h-4 w-4" />
                      </Button>
                      {canRemove && student.hasHistory !== false && student.status === 'active' && (
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button variant="ghost" size="sm" aria-label={`Inativar aluno ${student.full_name}`}>
                              Inativar
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Inativar aluno</AlertDialogTitle>
                              <AlertDialogDescription>
                                "{student.full_name}" tem histórico (turma, contrato, mensalidade, renegociação ou serviço) e não
                                pode ser excluído. Ao inativar, o histórico é mantido. Contratos e mensalidades não são alterados:
                                se o aluno saiu, cancele o contrato na tela Contratos.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancelar</AlertDialogCancel>
                              <AlertDialogAction onClick={() => onInactivate?.(student.id)}>Inativar</AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      )}
                      {canRemove && student.hasHistory === false && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive hover:bg-destructive/10"
                            aria-label={`Excluir aluno ${student.full_name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Confirmar Exclusão</AlertDialogTitle>
                            <AlertDialogDescription>
                              Tem certeza que deseja excluir o aluno "{student.full_name}"? Esta ação não pode ser desfeita.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                            <AlertDialogAction onClick={() => onDelete(student.id)}>
                              Excluir
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <p className="text-sm text-muted-foreground">
            Página {page} de {totalPages} — {students.length} alunos
          </p>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
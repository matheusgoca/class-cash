import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Edit2, Trash2, Search, Users, ChevronLeft, ChevronRight } from 'lucide-react';
import { classCapacity, classOccupancyLabel, type OccupancyLabel } from '@/lib/classHealth';
import { StatusBadge, type StatusTone } from '@/components/base/StatusBadge';

const PAGE_SIZE = 10;

// Sem tom: "Capacidade não definida" não diz nada sobre a lotação e fica com o selo local.
const OCCUPANCY_BADGE: Record<OccupancyLabel, { text: string; tone?: StatusTone }> = {
  full: { text: 'Quase Lotada', tone: 'informativo' },
  moderate: { text: 'Moderada', tone: 'sucesso' },
  available: { text: 'Disponível', tone: 'atencao' },
  undefined: { text: 'Capacidade não definida' },
};

interface Class {
  id: string;
  name: string;
  description?: string;
  max_capacity: number | null;
  color: string;
  class_teachers?: Array<{
    teacher_id: string;
    teachers: { id: string; full_name: string; email: string; status: string };
  }>;
  student_count?: number;
}

interface ClassTableProps {
  classes: Class[];
  onEdit: (classData: Class) => void;
  onDelete: (classId: string) => void;
  searchTerm: string;
  onSearchChange: (term: string) => void;
}

export const ClassTable: React.FC<ClassTableProps> = ({
  classes,
  onEdit,
  onDelete,
  searchTerm,
  onSearchChange,
}) => {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(classes.length / PAGE_SIZE));
  const paginated = classes.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const getTeacherName = (cls: Class) => {
    if (cls.class_teachers && cls.class_teachers.length > 0) {
      return cls.class_teachers.map(ct => ct.teachers.full_name).join(', ');
    }
    return 'Sem professor';
  };

  return (
    <div className="space-y-4">
      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
        <Input
          placeholder="Buscar por nome da turma..."
          value={searchTerm}
          onChange={(e) => onSearchChange(e.target.value)}
          className="pl-10"
        />
      </div>

      {/* Table */}
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Turma</TableHead>
              <TableHead>Professor</TableHead>
              <TableHead>Alunos</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {classes.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                  Nenhuma turma encontrada
                </TableCell>
              </TableRow>
            ) : (
              paginated.map((cls) => {
                const studentCount = cls.student_count || 0;
                const occupancy = OCCUPANCY_BADGE[classOccupancyLabel(studentCount, cls.max_capacity)];
                return (
                  <TableRow key={cls.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div 
                          className="w-3 h-3 rounded-full" 
                          style={{ backgroundColor: cls.color }}
                        />
                        <span className="font-medium">{cls.name}</span>
                      </div>
                    </TableCell>
                    <TableCell>{getTeacherName(cls)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Users className="h-4 w-4 text-muted-foreground" />
                        <span>{`${studentCount}/${classCapacity(cls.max_capacity) ?? '—'}`}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      {occupancy.tone ? (
                        // Acima da capacidade é perigo, com o mesmo texto de "Quase Lotada".
                        <StatusBadge tone={studentCount > (classCapacity(cls.max_capacity) ?? Infinity) ? 'perigo' : occupancy.tone}>
                          {occupancy.text}
                        </StatusBadge>
                      ) : (
                        <Badge className="bg-muted text-muted-foreground">{occupancy.text}</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onEdit(cls)}
                        >
                          <Edit2 className="h-4 w-4" />
                        </Button>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:text-destructive hover:bg-destructive/10"
                              aria-label={`Excluir turma ${cls.name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Confirmar Exclusão</AlertDialogTitle>
                              <AlertDialogDescription>
                                Tem certeza que deseja excluir a turma "{cls.name}"? Esta ação não pode ser desfeita.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancelar</AlertDialogCancel>
                              <AlertDialogAction onClick={() => onDelete(cls.id)}>
                                Excluir
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <p className="text-sm text-muted-foreground">
            Página {page} de {totalPages} — {classes.length} turmas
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